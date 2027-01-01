/**
 * Leva para o Google o que está no app (calendário e planilha do fechamento).
 * Idempotente: ids de evento derivados da chave + mapa google_items; só chama o que mudou.
 */
import { monthCsvRows, toCsv } from "@/core/budget/csv";
import { addMonthsToMonth, monthOf, todayLocal } from "@/core/budget/time";
import {
  billEvents,
  cardClosingEvents,
  routineEvents,
  TIME_ZONE,
  type DesiredEvent,
} from "@/core/google/events";
import { loadMonthBills } from "../bills.server";
import { loadBudgetData } from "../budget-data.server";
import type { Sql } from "../db.server";
import {
  CALENDAR,
  gone,
  GoogleError,
  googleClient,
  type GoogleClient,
} from "./api.server";
import {
  accessToken,
  missingConfig,
  resolveNotices,
  RevokedError,
} from "./auth.server";
import { putFile, sha } from "./drive.server";
import { dropItem, listItems, putItem, type Item } from "./items.server";

export type SyncResult = "ok" | "off" | "busy" | "revoked" | "failed";

/** Meses passados que ainda recebem atualização (conta paga com atraso). */
const LOOK_BACK = 3;

async function ensureCalendar(
  sql: Sql,
  userId: string,
  g: GoogleClient,
  current: string | null,
) {
  if (current) {
    try {
      await g.json(
        "GET",
        `${CALENDAR}/calendars/${encodeURIComponent(current)}`,
      );
      return current;
    } catch (e) {
      if (!gone(e)) throw e;
    }
  }
  const { id } = await g.json<{ id: string }>("POST", `${CALENDAR}/calendars`, {
    summary: "Meu Acessor",
    timeZone: TIME_ZONE,
  });
  // Calendário novo: os eventos antigos não existem mais.
  await sql`
    DELETE FROM google_items WHERE user_id = ${userId}
      AND (key LIKE 'bill:%' OR key LIKE 'card:%' OR key IN ('weekly', 'monthly'))`;
  await sql`UPDATE google_connections SET calendar_id = ${id} WHERE user_id = ${userId}`;
  return id;
}

/** Id determinístico, no alfabeto aceito pela API (base32hex: 0-9 e a-v). */
export const eventId = (userId: string, key: string) =>
  `ma${sha(`${userId}:${key}`).slice(0, 40)}`;

async function writeEvent(
  g: GoogleClient,
  base: string,
  id: string,
  event: DesiredEvent,
  known: boolean,
) {
  const body = { ...event.body, id, status: "confirmed" };
  const update = () => g.json("PUT", `${base}/${id}`, body);
  const insert = () => g.json("POST", base, body);
  if (known) {
    try {
      await update();
    } catch (e) {
      if (!gone(e)) throw e;
      await insert();
    }
    return;
  }
  try {
    await insert();
  } catch (e) {
    // 409: já existe (mapa perdido ou evento apagado antes). Atualizar também o traz de volta.
    if (!(e instanceof GoogleError && e.status === 409)) throw e;
    await update();
  }
}

async function desiredEvents(
  sql: Sql,
  userId: string,
  items: Item[],
  connectedOn: string,
) {
  const current = monthOf(todayLocal());
  const oldest = addMonthsToMonth(current, -LOOK_BACK);
  const months = new Set([current, addMonthsToMonth(current, 1)]);
  for (const i of items) {
    if (i.key.startsWith("bill:") && i.month && i.month >= oldest)
      months.add(i.month);
  }
  const cards = await sql<{ id: string; name: string; closing_day: number }[]>`
    SELECT id, name, closing_day FROM fin_accounts
    WHERE user_id = ${userId} AND kind = 'card' AND active AND in_personal_budget
      AND default_entity = 'pessoal' AND closing_day IS NOT NULL`;
  const events = routineEvents(connectedOn);
  for (const month of months) {
    events.push(...billEvents(month, await loadMonthBills(sql, userId, month)));
    events.push(...cardClosingEvents(month, [...cards]));
  }
  return { events, months, current };
}

async function syncCalendar(
  sql: Sql,
  userId: string,
  g: GoogleClient,
  conn: { calendar_id: string | null; connected_at: string },
) {
  const calendar = await ensureCalendar(sql, userId, g, conn.calendar_id);
  const base = `${CALENDAR}/calendars/${encodeURIComponent(calendar)}/events`;
  const items = await listItems(sql, userId);
  const map = new Map(items.map((i) => [i.key, i]));
  const { events, months, current } = await desiredEvents(
    sql,
    userId,
    items,
    todayLocal(new Date(conn.connected_at)),
  );

  const wanted = new Set<string>();
  for (const event of events) {
    wanted.add(event.key);
    const known = map.get(event.key);
    // Mês passado só atualiza o que já estava no calendário.
    if (!known && event.month && event.month < current) continue;
    const hash = sha(JSON.stringify(event.body));
    if (known?.hash === hash) continue;
    const id = eventId(userId, event.key);
    await writeEvent(g, base, id, event, !!known);
    await putItem(sql, userId, event.key, id, hash, event.month);
  }

  // Conta excluída ou desativada sai do calendário (o histórico de meses passados fica).
  for (const item of items) {
    const isBill = item.key.startsWith("bill:");
    if (!isBill && !item.key.startsWith("card:")) continue;
    if (wanted.has(item.key) || !item.month || !months.has(item.month))
      continue;
    if (item.month < current && !item.key.startsWith("bill:fatura:")) continue;
    try {
      await g.json("DELETE", `${base}/${item.google_id}`);
    } catch (e) {
      if (!gone(e)) throw e;
    }
    await dropItem(sql, userId, item.key);
  }
}

/** Planilha do fechamento do mês anterior. */
async function syncClose(sql: Sql, userId: string, g: GoogleClient) {
  const month = addMonthsToMonth(monthOf(todayLocal()), -1);
  const rows = monthCsvRows(await loadBudgetData(sql, userId, month), month);
  if (rows.length < 2) return; // só o cabeçalho
  await putFile(sql, userId, g, {
    key: `close:${month}`,
    month,
    name: `Fechamento ${month}.csv`,
    mime: "text/csv",
    bytes: Buffer.from(toCsv(rows), "utf8"),
  });
}

async function markRevoked(sql: Sql, userId: string) {
  const [lost] = await sql`
    UPDATE google_connections SET refresh_token_enc = NULL, status = 'revoked'
    WHERE user_id = ${userId} AND status = 'connected' RETURNING user_id`;
  if (!lost) return; // o dono desconectou enquanto sincronizava
  await addNotice(
    sql,
    userId,
    `google:revoked:${todayLocal()}`,
    "O acesso ao Google caiu",
    "A Agenda e o Drive pararam de atualizar. Conecte de novo em Minha conta.",
  );
}

/** Um aviso aberto por vez; dispensado não volta no mesmo dia. */
export async function addNotice(
  sql: Sql,
  userId: string,
  key: string,
  title: string,
  body: string,
) {
  await sql`
    INSERT INTO fin_notices (user_id, kind, dedupe_key, title, body)
    SELECT ${userId}, 'google_failed', ${key}, ${title}, ${body}
    WHERE NOT EXISTS (SELECT 1 FROM fin_notices
      WHERE user_id = ${userId} AND kind = 'google_failed' AND resolved_at IS NULL AND dismissed_at IS NULL)
    ON CONFLICT (user_id, dedupe_key) DO NOTHING`;
}

export const errorTag = (e: unknown) =>
  e instanceof GoogleError
    ? `${e.name} ${e.status}`
    : e instanceof Error
      ? e.name
      : "erro";

async function runOnce(sql: Sql, userId: string): Promise<SyncResult> {
  const [conn] = await sql`
    SELECT refresh_token_enc, calendar_id, connected_at FROM google_connections
    WHERE user_id = ${userId} AND status = 'connected'`;
  if (!conn?.refresh_token_enc) return "off";
  try {
    const g = googleClient(await accessToken(userId, conn.refresh_token_enc));
    await syncCalendar(sql, userId, g, conn as never);
    await syncClose(sql, userId, g);
    await sql`UPDATE google_connections SET last_sync_at = now() WHERE user_id = ${userId}`;
    await resolveNotices(sql, userId);
    return "ok";
  } catch (e) {
    if (e instanceof RevokedError) {
      await markRevoked(sql, userId);
      return "revoked";
    }
    console.error(`[google] sincronização falhou: ${errorTag(e)}`);
    return "failed";
  }
}

export async function syncGoogle(
  sql: Sql,
  userId: string,
): Promise<SyncResult> {
  if (missingConfig().length) return "off";
  // Trava no banco; uma trava esquecida (reinício no meio) vence em 5 minutos.
  const claim = () => sql`
    UPDATE google_connections SET sync_started_at = now(), sync_pending = false
    WHERE user_id = ${userId} AND status = 'connected'
      AND (sync_started_at IS NULL OR sync_started_at < now() - interval '5 minutes')
    RETURNING user_id`;
  if ((await claim()).length === 0) {
    const [waiting] = await sql`
      UPDATE google_connections SET sync_pending = true
      WHERE user_id = ${userId} AND status = 'connected' RETURNING user_id`;
    return waiting ? "busy" : "off";
  }
  // Se pediram outra enquanto rodava, repete (no máximo 3 voltas).
  for (let round = 1; ; round++) {
    let result: SyncResult = "failed";
    let again = false;
    try {
      result = await runOnce(sql, userId);
    } finally {
      const [row] = await sql`
        UPDATE google_connections SET sync_started_at = NULL
        WHERE user_id = ${userId} RETURNING sync_pending`;
      again = !!row?.sync_pending;
    }
    if (
      result !== "ok" ||
      !again ||
      round === 3 ||
      (await claim()).length === 0
    )
      return result;
  }
}

/** Depois de marcar uma conta: não atrasa a tela. Falha aqui o agendador recupera. */
export function syncInBackground(sql: Sql, userId: string): void {
  if (missingConfig().length) return;
  void syncGoogle(sql, userId).catch((e) =>
    console.error(`[google] ${errorTag(e)}`),
  );
}
