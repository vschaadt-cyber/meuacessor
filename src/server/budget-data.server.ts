/**
 * Carrega do banco o que as funções puras de src/core/budget precisam.
 * Toda consulta filtra por user_id.
 */
import { FALLBACK_CATEGORIES } from "@/core/ledger/categories";
import { todayLocal } from "@/core/budget/time";
import type {
  BudgetData,
  BudgetEntry,
  BudgetSettings,
  Month,
  Saving,
  SyncStatus,
} from "@/core/budget/types";
import type { Sql } from "./db.server";
import { SYNC_STALE_MINUTES, toLocalDate } from "./pierre.server";

export const SETTINGS_COLUMNS = [
  "monthly_income",
  "spending_limit",
  "savings_goal",
  "salary_account_id",
  "salary_match",
  "salary_min_amount",
  "sync_enabled",
  "sync_hour",
] as const;

export const SAVING_COLUMNS = [
  "id",
  "date",
  "amount",
  "entry_id",
  "origin",
  "status",
  "note",
] as const;

/** Lê as metas; cria a linha com os padrões se faltar. */
export async function loadSettings(
  sql: Sql,
  userId: string,
): Promise<BudgetSettings> {
  await sql`INSERT INTO fin_budget_settings (user_id) VALUES (${userId}) ON CONFLICT (user_id) DO NOTHING`;
  const [row] = await sql<BudgetSettings[]>`
    SELECT ${sql([...SETTINGS_COLUMNS])} FROM fin_budget_settings WHERE user_id = ${userId}`;
  return { ...row };
}

export async function loadSavings(sql: Sql, userId: string): Promise<Saving[]> {
  const rows = await sql<Saving[]>`
    SELECT ${sql([...SAVING_COLUMNS])} FROM fin_savings
    WHERE user_id = ${userId} ORDER BY date, created_at`;
  return [...rows];
}

async function loadCategories(
  sql: Sql,
  userId: string,
): Promise<BudgetData["categories"]> {
  const list = () => sql`
    SELECT id, slug, label, color, icon, group_key, counts_as_spending, kind, monthly_budget,
           is_system, active, sort_order
    FROM fin_categories WHERE user_id = ${userId} ORDER BY sort_order`;
  let rows = await list();
  // Primeiro acesso: mesmas categorias padrão que getCategories cria.
  if (rows.length === 0) {
    const seed = FALLBACK_CATEGORIES.map(({ id: _id, ...c }) => ({
      ...c,
      user_id: userId,
    }));
    await sql`INSERT INTO fin_categories ${sql(seed)} ON CONFLICT (user_id, slug) DO NOTHING`;
    rows = await list();
  }
  return [...rows] as never;
}

/** Primeiro dia do mês `n` meses antes de `month`. */
function monthsBefore(month: Month, n: number): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 - n, 1)).toISOString().slice(0, 10);
}

/** `month`: mês consultado; se for antigo, o histórico carregado é ampliado. */
export async function loadBudgetData(
  sql: Sql,
  userId: string,
  month?: Month,
): Promise<BudgetData> {
  const today = todayLocal();
  const recent = monthsBefore(today.slice(0, 7), 13);
  const older = month ? monthsBefore(month, 4) : recent;
  const since = older < recent ? older : recent;
  // Parcelas guardam a data da compra: precisam de uma janela maior.
  const installmentsSince = monthsBefore(since.slice(0, 7), 36);

  const [
    settings,
    accounts,
    entries,
    categories,
    recurring,
    recurringPayments,
    savings,
  ] = await Promise.all([
    loadSettings(sql, userId),
    sql`
        SELECT id, kind, name, institution, number, default_entity, balance, available_balance,
               swept_cash, credit_limit, available_limit, closing_day, due_day, origin, active,
               last_synced_at, in_personal_budget
        FROM fin_accounts WHERE user_id = ${userId} ORDER BY kind, name`,
    sql`
        SELECT id, account_id, date, description, description_raw, amount, flow, category, entity,
               origin, reference_month, installment_number, total_installments, superseded,
               raw->'creditCardMetadata'->>'purchaseDate' AS purchase_date,
               raw->>'operationType' AS operation_type
        FROM fin_entries
        WHERE user_id = ${userId} AND superseded = false
          AND (date >= ${since} OR (total_installments > 1 AND date >= ${installmentsSince}))
        ORDER BY date, id`,
    loadCategories(sql, userId),
    sql`
        SELECT id, description, amount, due_day, category, entity, payment_method, match_key,
               starts_on, ends_on, active
        FROM fin_recurring WHERE user_id = ${userId} ORDER BY due_day, id`,
    sql`
        SELECT recurring_id, month, paid, amount, entry_id
        FROM fin_recurring_payments WHERE user_id = ${userId}`,
    loadSavings(sql, userId),
  ]);

  return {
    today,
    settings,
    accounts: [...accounts] as never,
    entries: entries.map(
      (e) =>
        ({
          ...e,
          purchase_date: toLocalDate(e.purchase_date as string | null),
        }) as BudgetEntry,
    ),
    categories,
    recurring: [...recurring] as never,
    recurringPayments: [...recurringPayments] as never,
    savings,
  };
}

export async function loadSyncStatus(
  sql: Sql,
  userId: string,
): Promise<SyncStatus> {
  const [r] = await sql`
    SELECT
      (SELECT max(finished_at) FROM pluggy_sync_runs WHERE user_id = ${userId} AND ok) AS last_success,
      (SELECT max(started_at) FROM pluggy_sync_runs WHERE user_id = ${userId}) AS last_attempt,
      (SELECT CASE WHEN ok THEN NULL ELSE error END FROM pluggy_sync_runs
        WHERE user_id = ${userId} AND finished_at IS NOT NULL ORDER BY started_at DESC LIMIT 1) AS last_error,
      EXISTS (SELECT 1 FROM pluggy_sync_runs WHERE user_id = ${userId} AND finished_at IS NULL
        AND started_at > now() - make_interval(mins => ${SYNC_STALE_MINUTES})) AS running`;
  return {
    lastSuccessAt: r.last_success ?? null,
    lastAttemptAt: r.last_attempt ?? null,
    lastError: r.last_error ?? null,
    running: r.running,
  };
}
