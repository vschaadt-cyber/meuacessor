/**
 * Grava o que as funções puras decidem: poupança reconhecida no extrato e avisos.
 * Usado pela tela (getBudgetOverview) e pelo agendador.
 */
import { planNotices } from "@/core/budget/notices";
import { detectSavings } from "@/core/budget/savings";
import type {
  BudgetData,
  BudgetNotice,
  Month,
  NoticeDraft,
  NoticeState,
} from "@/core/budget/types";
import type { Sql } from "./db.server";
import { loadBudgetData, loadSavings } from "./budget-data.server";
import { storeCashNotice } from "./outlook.server";

async function storeSavings(
  sql: Sql,
  userId: string,
  data: BudgetData,
): Promise<boolean> {
  const { create, link } = detectSavings(data);
  // Ligar antes de criar: o lançamento do registro manual não pode virar um segundo.
  for (const l of link) {
    await sql`
      UPDATE fin_savings SET entry_id = ${l.entry_id}
      WHERE id = ${l.saving_id} AND user_id = ${userId} AND entry_id IS NULL
        AND EXISTS (SELECT 1 FROM fin_entries WHERE id = ${l.entry_id} AND user_id = ${userId})
        AND NOT EXISTS (SELECT 1 FROM fin_savings WHERE user_id = ${userId} AND entry_id = ${l.entry_id})`;
  }
  for (const c of create) {
    await sql`
      INSERT INTO fin_savings (user_id, date, amount, entry_id, origin)
      SELECT ${userId}, ${c.date}, ${c.amount}, id, 'auto'
      FROM fin_entries WHERE id = ${c.entry_id} AND user_id = ${userId}
      ON CONFLICT (user_id, entry_id) WHERE entry_id IS NOT NULL DO NOTHING`;
  }
  return create.length > 0 || link.length > 0;
}

async function insertNotice(
  sql: Sql,
  userId: string,
  n: NoticeDraft,
  dismissed: boolean,
) {
  // Mesma chave: só atualiza o texto de um aviso ainda aberto; fechado nunca reaparece.
  await sql`
    INSERT INTO fin_notices (user_id, kind, dedupe_key, title, body, data, dismissed_at)
    VALUES (${userId}, ${n.kind}, ${n.dedupe_key}, ${n.title}, ${n.body}, ${sql.json(n.data)},
            ${dismissed ? sql`now()` : null})
    ON CONFLICT (user_id, dedupe_key) DO UPDATE
      SET title = EXCLUDED.title, body = EXCLUDED.body, data = EXCLUDED.data
      WHERE fin_notices.dismissed_at IS NULL AND fin_notices.resolved_at IS NULL`;
}

async function storeNotices(sql: Sql, userId: string, data: BudgetData) {
  // Aviso de falha deixa de valer com qualquer sincronização (manual ou agendada) posterior.
  await sql`
    UPDATE fin_notices n SET resolved_at = now()
    WHERE n.user_id = ${userId} AND n.kind = 'sync_failed' AND n.resolved_at IS NULL
      AND EXISTS (SELECT 1 FROM pluggy_sync_runs r
        WHERE r.user_id = n.user_id AND r.ok AND r.finished_at > n.created_at)`;

  // Lembretes que chegaram na data viram aviso (fechado nunca reaparece).
  await sql`
    INSERT INTO fin_notices (user_id, kind, dedupe_key, title, body, data)
    SELECT user_id, 'reminder', 'reminder:' || id, title, detail,
           jsonb_build_object('date', remind_on)
    FROM fin_reminders WHERE user_id = ${userId} AND remind_on <= ${data.today}
    ON CONFLICT (user_id, dedupe_key) DO NOTHING`;

  const existing = await sql<NoticeState[]>`
    SELECT dedupe_key, kind, dismissed_at IS NOT NULL AS dismissed, resolved_at IS NOT NULL AS resolved
    FROM fin_notices WHERE user_id = ${userId}`;
  const plan = planNotices(data, [...existing]);

  if (plan.resolve.length) {
    await sql`
      UPDATE fin_notices SET resolved_at = now()
      WHERE user_id = ${userId} AND resolved_at IS NULL AND dedupe_key IN ${sql(plan.resolve)}`;
  }
  for (const n of plan.silent) await insertNotice(sql, userId, n, true);
  for (const n of plan.create) await insertNotice(sql, userId, n, false);
}

/** Carrega os dados, reconhece poupança e atualiza os avisos. Devolve os dados já atualizados. */
export async function refreshBudget(
  sql: Sql,
  userId: string,
  month?: Month,
): Promise<BudgetData> {
  const data = await loadBudgetData(sql, userId, month);
  if (await storeSavings(sql, userId, data))
    data.savings = await loadSavings(sql, userId);
  await storeNotices(sql, userId, data);
  // Falha aqui não pode esconder o orçamento.
  await storeCashNotice(sql, userId).catch((e) =>
    console.error(`[avisos] previsão de caixa: ${e instanceof Error ? e.name : "erro"}`),
  );
  return data;
}

export async function listOpenNotices(
  sql: Sql,
  userId: string,
): Promise<BudgetNotice[]> {
  const rows = await sql<BudgetNotice[]>`
    SELECT id, kind, dedupe_key, title, body, data, created_at
    FROM fin_notices
    WHERE user_id = ${userId} AND dismissed_at IS NULL AND resolved_at IS NULL
    ORDER BY created_at DESC, dedupe_key`;
  return [...rows];
}
