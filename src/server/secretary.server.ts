/** Secretária no banco. Usado pela tela e pelo conector do Claude. */
import { cleanText } from "@/core/mcp/sanitize";
import { todayLocal } from "@/core/budget/time";
import type {
  LifeArea,
  LifeItem,
  LifeKind,
  LifeStatus,
} from "@/core/secretary/agenda";
import type { Sql } from "./db.server";

/** Erro cuja mensagem pode ser mostrada. */
export class SecretaryError extends Error {}

const MAX_OPEN = 300;

/**
 * Texto do dono fica como ele digitou (telefone e endereço inclusive); o que vem do Claude perde
 * documentos e números longos. A saída para o Claude é sempre mascarada, nos dois casos.
 */
/* eslint-disable no-control-regex */
const tidy = (value: string, max: number, mask: boolean) =>
  mask
    ? cleanText(value, max)
    : value
        .replace(
          /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]+/g,
          " ",
        )
        .trim()
        .slice(0, max);
/* eslint-enable no-control-regex */

/** O que a lista mostra: aberto, menos o compromisso que já passou. */
const visible = (sql: Sql, userId: string, today: string) =>
  sql`user_id = ${userId} AND status = 'open' AND NOT (kind = 'compromisso' AND due_on < ${today})`;

export interface NewLifeItem {
  kind: LifeKind;
  title: string;
  detail?: string;
  person?: string;
  area?: LifeArea;
  due_on?: string | null;
  due_time?: string | null;
  origin: LifeItem["origin"];
  source_key?: string | null;
}

export interface LifePatch {
  kind?: LifeKind;
  title?: string;
  detail?: string;
  person?: string;
  area?: LifeArea;
  due_on?: string | null;
  due_time?: string | null;
  status?: LifeStatus;
}

/** Anotações abertas e lembretes a partir de hoje. Compromisso que já passou sai sozinho. */
export async function listLifeItems(
  sql: Sql,
  userId: string,
): Promise<LifeItem[]> {
  const today = todayLocal();
  const [items, reminders] = await Promise.all([
    sql<LifeItem[]>`
      SELECT id, kind, title, detail, person, area, due_on, to_char(due_time, 'HH24:MI') AS due_time, origin
      FROM life_items
      WHERE ${visible(sql, userId, today)}
      ORDER BY due_on NULLS LAST, due_time NULLS FIRST, created_at LIMIT ${MAX_OPEN}`,
    sql<LifeItem[]>`
      SELECT id, 'lembrete' AS kind, title, detail, '' AS person, 'pessoal' AS area, remind_on AS due_on,
             NULL AS due_time, 'claude' AS origin
      FROM fin_reminders WHERE user_id = ${userId} AND remind_on >= ${today}
      ORDER BY remind_on LIMIT 100`,
  ]);
  return [...items, ...reminders];
}

function check(i: {
  kind: LifeKind;
  title: string;
  due_on: string | null;
  due_time: string | null;
}) {
  if (!i.title) throw new SecretaryError("Escreva o título.");
  if (i.kind === "compromisso" && !i.due_on)
    throw new SecretaryError("Compromisso precisa de uma data.");
  if (i.due_time && !i.due_on)
    throw new SecretaryError("Informe a data junto com a hora.");
}

/** Compromisso passado não aparece na lista: aceitar um seria perder a anotação. */
function checkFuture(i: { kind: LifeKind; due_on: string | null }) {
  if (i.kind === "compromisso" && i.due_on && i.due_on < todayLocal())
    throw new SecretaryError("Esse dia já passou. Confira a data.");
}

/** Trave o usuário antes (lockUser ou locked): a conferência de repetido depende disso. */
export async function addLifeItem(
  sql: Sql,
  userId: string,
  input: NewLifeItem,
): Promise<{ id: string; created: boolean }> {
  const mask = input.origin !== "manual";
  const row = {
    kind: input.kind,
    title: tidy(input.title, 120, mask),
    person: tidy(input.person ?? "", 80, mask),
    due_on: input.due_on || null,
    due_time: input.due_time || null,
  };
  check(row);
  checkFuture(row);
  // Mesma mensagem, ou a mesma anotação ainda aberta: devolve a que já existe.
  const [old] = await sql<{ id: string }[]>`
    SELECT id FROM life_items WHERE user_id = ${userId} AND (
      ${input.source_key ? sql`source_key = ${input.source_key} OR` : sql``}
      (status = 'open' AND kind = ${row.kind} AND lower(title) = lower(${row.title})
       AND lower(person) = lower(${row.person})
       AND due_on IS NOT DISTINCT FROM ${row.due_on}::date AND due_time IS NOT DISTINCT FROM ${row.due_time}::time))
    LIMIT 1`;
  if (old) return { id: old.id, created: false };
  const [{ n }] = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM life_items WHERE ${visible(sql, userId, todayLocal())}`;
  if (n >= MAX_OPEN)
    throw new SecretaryError(
      "Há anotações abertas demais. Resolva ou descarte algumas.",
    );
  const [created] = await sql<{ id: string }[]>`
    INSERT INTO life_items (user_id, kind, title, detail, person, area, due_on, due_time, origin, source_key)
    VALUES (${userId}, ${row.kind}, ${row.title}, ${tidy(input.detail ?? "", 500, mask)},
            ${row.person}, ${input.area ?? "pessoal"}, ${row.due_on}, ${row.due_time},
            ${input.origin}, ${input.source_key ?? null})
    RETURNING id`;
  return { id: created.id, created: true };
}

/** Chame dentro de uma transação com o usuário travado. */
export async function updateLifeItem(
  sql: Sql,
  userId: string,
  id: string,
  patch: LifePatch,
  mask: boolean,
): Promise<void> {
  const [cur] = await sql`
    SELECT kind, title, detail, person, area, due_on, due_time, status, closed_at
    FROM life_items WHERE id = ${id} AND user_id = ${userId}`;
  if (!cur) throw new SecretaryError("Anotação não encontrada.");
  const due_on =
    patch.due_on === undefined
      ? (cur.due_on as string | null)
      : patch.due_on || null;
  const next = {
    kind: patch.kind ?? (cur.kind as LifeKind),
    title:
      patch.title === undefined
        ? (cur.title as string)
        : tidy(patch.title, 120, mask),
    detail:
      patch.detail === undefined ? cur.detail : tidy(patch.detail, 500, mask),
    person:
      patch.person === undefined ? cur.person : tidy(patch.person, 80, mask),
    area: patch.area ?? cur.area,
    due_on,
    // Tirar a data tira a hora junto.
    due_time:
      patch.due_time === undefined
        ? due_on
          ? (cur.due_time as string | null)
          : null
        : patch.due_time || null,
    status: patch.status ?? (cur.status as LifeStatus),
  };
  check(next);
  if (patch.due_on !== undefined || patch.kind) checkFuture(next);
  await sql`
    UPDATE life_items SET kind = ${next.kind}, title = ${next.title}, detail = ${next.detail},
      person = ${next.person}, area = ${next.area}, due_on = ${next.due_on}, due_time = ${next.due_time},
      status = ${next.status}, closed_at = ${next.status === "open" ? null : sql`COALESCE(closed_at, now())`}
    WHERE id = ${id} AND user_id = ${userId}`;
}

/** Remove o lembrete e fecha o aviso que ele já tenha gerado. Chame dentro de uma transação. */
export async function removeReminder(
  sql: Sql,
  userId: string,
  id: string,
): Promise<void> {
  await sql`DELETE FROM fin_reminders WHERE id = ${id} AND user_id = ${userId}`;
  await sql`
    UPDATE fin_notices SET dismissed_at = now()
    WHERE user_id = ${userId} AND dedupe_key = ${"reminder:" + id} AND dismissed_at IS NULL`;
}
