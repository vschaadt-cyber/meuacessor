/** Implementação de BudgetApi (src/core/budget/types.ts). Tudo filtrado por user_id. */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/server/middleware";
import { todayLocal } from "@/core/budget/time";
import type { BudgetApi, Saving } from "@/core/budget/types";

type Out<K extends keyof BudgetApi> = BudgetApi[K]["output"];

const MONTH = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const DATE = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((d) => {
    const t = new Date(`${d}T00:00:00Z`);
    return !isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
  }, "Data inválida");
const ID = z.string().uuid();
const MONEY = z.number().finite().min(-1e9).max(1e9);

const monthInput = (i: unknown) => z.object({ month: MONTH }).parse(i);
const idInput = (i: unknown) => z.object({ id: ID }).parse(i);

export const getBudgetOverview = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .inputValidator((i: { month?: string } | undefined) =>
    z.object({ month: MONTH.optional() }).parse(i ?? {}),
  )
  .handler(async ({ context, data }): Promise<Out<"getBudgetOverview">> => {
    const { sql, userId } = context;
    const { refreshBudget, listOpenNotices } =
      await import("@/server/budget-notices.server");
    const { loadSyncStatus } = await import("@/server/budget-data.server");
    const { computeSummary, computeCategories } =
      await import("@/core/budget/forecast");
    const { computeSavings } = await import("@/core/budget/savings");

    const budget = await refreshBudget(sql, userId, data.month);
    const month = data.month ?? budget.today.slice(0, 7);
    const [notices, sync] = await Promise.all([
      listOpenNotices(sql, userId),
      loadSyncStatus(sql, userId),
    ]);
    return {
      summary: computeSummary(budget, month),
      savings: computeSavings(budget, month),
      categories: computeCategories(budget, month),
      notices,
      sync,
    };
  });

export const getBudgetSettings = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<Out<"getBudgetSettings">> => {
    const { loadSettings } = await import("@/server/budget-data.server");
    return loadSettings(context.sql, context.userId);
  });

const settingsSchema = z
  .object({
    monthly_income: MONEY.min(0),
    spending_limit: MONEY.positive(),
    savings_goal: MONEY.min(0),
    salary_account_id: ID.nullable(),
    salary_match: z
      .string()
      .trim()
      .max(120)
      .nullable()
      .transform((v) => v || null),
    salary_min_amount: MONEY.min(0),
    sync_enabled: z.boolean(),
    sync_hour: z.number().int().min(0).max(23),
  })
  .partial();

export const saveBudgetSettings = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((i: BudgetApi["saveBudgetSettings"]["input"]) =>
    settingsSchema.parse(i),
  )
  .handler(async ({ context, data }): Promise<Out<"saveBudgetSettings">> => {
    const { sql, userId } = context;
    const { defined } = await import("@/server/db.server");
    const { loadSettings } = await import("@/server/budget-data.server");
    await loadSettings(sql, userId); // garante a linha
    if (data.salary_account_id) {
      const [own] = await sql`
        SELECT 1 FROM fin_accounts WHERE id = ${data.salary_account_id} AND user_id = ${userId}`;
      if (!own) throw new Error("Conta não encontrada");
    }
    const patch = defined(data);
    if (Object.keys(patch).length) {
      await sql`UPDATE fin_budget_settings SET ${sql(patch)} WHERE user_id = ${userId}`;
    }
    return loadSettings(sql, userId);
  });

export const setCategoryBudget = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((i: BudgetApi["setCategoryBudget"]["input"]) =>
    z
      .object({ category_id: ID, monthly_budget: MONEY.positive().nullable() })
      .parse(i),
  )
  .handler(async ({ context, data }): Promise<Out<"setCategoryBudget">> => {
    const { sql, userId } = context;
    const [row] = await sql`
      UPDATE fin_categories SET monthly_budget = ${data.monthly_budget}
      WHERE id = ${data.category_id} AND user_id = ${userId} RETURNING id`;
    if (!row) throw new Error("Categoria não encontrada");
    return { ok: true };
  });

export const listBudgetAccounts = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<Out<"listBudgetAccounts">> => {
    const { sql, userId } = context;
    const rows = await sql`
      SELECT id, name, institution, kind, in_personal_budget
      FROM fin_accounts WHERE user_id = ${userId} ORDER BY kind, name`;
    return [...rows] as never;
  });

export const setAccountInBudget = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((i: BudgetApi["setAccountInBudget"]["input"]) =>
    z.object({ id: ID, in_personal_budget: z.boolean() }).parse(i),
  )
  .handler(async ({ context, data }): Promise<Out<"setAccountInBudget">> => {
    const { sql, userId } = context;
    const [row] = await sql`
      UPDATE fin_accounts SET in_personal_budget = ${data.in_personal_budget}
      WHERE id = ${data.id} AND user_id = ${userId} RETURNING id`;
    if (!row) throw new Error("Conta não encontrada");
    return { ok: true };
  });

export const listSavings = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .inputValidator(monthInput)
  .handler(async ({ context, data }): Promise<Out<"listSavings">> => {
    const { sql, userId } = context;
    const { SAVING_COLUMNS } = await import("@/server/budget-data.server");
    const rows = await sql<Saving[]>`
      SELECT ${sql([...SAVING_COLUMNS])} FROM fin_savings
      WHERE user_id = ${userId} AND status = 'confirmed'
        AND to_char(date, 'YYYY-MM') = ${data.month}
      ORDER BY date DESC, created_at DESC`;
    return [...rows];
  });

export const addSaving = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((i: BudgetApi["addSaving"]["input"]) =>
    z
      .object({
        amount: MONEY.refine((v) => Math.abs(v) >= 0.01, "Informe um valor"),
        date: DATE.optional(),
        entry_id: ID.optional(),
        note: z.string().trim().max(200).optional(),
      })
      .parse(i),
  )
  .handler(async ({ context, data }): Promise<Out<"addSaving">> => {
    const { sql, userId } = context;
    const { SAVING_COLUMNS } = await import("@/server/budget-data.server");
    const columns = sql([...SAVING_COLUMNS]);
    const date = data.date ?? todayLocal();
    const note = data.note || null;

    if (data.entry_id) {
      const [entry] = await sql`
        SELECT 1 FROM fin_entries WHERE id = ${data.entry_id} AND user_id = ${userId}`;
      if (!entry) throw new Error("Lançamento não encontrado");
      // Lançamento já registrado (ou dispensado): atualiza, sem somar de novo.
      const [row] = await sql<Saving[]>`
        INSERT INTO fin_savings (user_id, date, amount, entry_id, note)
        VALUES (${userId}, ${date}, ${data.amount}, ${data.entry_id}, ${note})
        ON CONFLICT (user_id, entry_id) WHERE entry_id IS NOT NULL DO UPDATE
          SET date = EXCLUDED.date, amount = EXCLUDED.amount, note = EXCLUDED.note,
              origin = 'manual', status = 'confirmed'
        RETURNING ${columns}`;
      return row;
    }

    // O banco já reconheceu esse mesmo dinheiro (valor igual, até 5 dias): passa a ser
    // o registro do dono, em vez de contar duas vezes.
    const [linked] = await sql<Saving[]>`
      UPDATE fin_savings SET origin = 'manual', note = ${note}
      WHERE id = (
        SELECT id FROM fin_savings
        WHERE user_id = ${userId} AND origin = 'auto' AND status = 'confirmed'
          AND amount = ${data.amount} AND abs(date - ${date}::date) <= 5
        ORDER BY abs(date - ${date}::date) LIMIT 1
        FOR UPDATE SKIP LOCKED)
      RETURNING ${columns}`;
    if (linked) return linked;

    const [row] = await sql<Saving[]>`
      INSERT INTO fin_savings (user_id, date, amount, note)
      VALUES (${userId}, ${date}, ${data.amount}, ${note})
      RETURNING ${columns}`;
    return row;
  });

export const dismissSaving = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator(idInput)
  .handler(async ({ context, data }): Promise<Out<"dismissSaving">> => {
    const { sql, userId } = context;
    const [row] = await sql`
      UPDATE fin_savings SET status = 'dismissed'
      WHERE id = ${data.id} AND user_id = ${userId} RETURNING id`;
    if (!row) throw new Error("Registro não encontrado");
    return { ok: true };
  });

export const listNotices = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<Out<"listNotices">> => {
    const { listOpenNotices } = await import("@/server/budget-notices.server");
    // `data` (jsonb) é serializável; o tipo do createServerFn não aceita Record genérico.
    return (await listOpenNotices(context.sql, context.userId)) as never;
  });

export const dismissNotice = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator(idInput)
  .handler(async ({ context, data }): Promise<Out<"dismissNotice">> => {
    const { sql, userId } = context;
    const [row] = await sql`
      UPDATE fin_notices SET dismissed_at = coalesce(dismissed_at, now())
      WHERE id = ${data.id} AND user_id = ${userId} RETURNING id`;
    if (!row) throw new Error("Aviso não encontrado");
    return { ok: true };
  });

export const getSyncStatus = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<Out<"getSyncStatus">> => {
    const { loadSyncStatus } = await import("@/server/budget-data.server");
    return loadSyncStatus(context.sql, context.userId);
  });

export const getMonthClose = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .inputValidator(monthInput)
  .handler(async ({ context, data }): Promise<Out<"getMonthClose">> => {
    const { loadBudgetData } = await import("@/server/budget-data.server");
    const { computeMonthClose } = await import("@/core/budget/close");
    return computeMonthClose(
      await loadBudgetData(context.sql, context.userId, data.month),
      data.month,
    );
  });

export const exportMonthCsv = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .inputValidator(monthInput)
  .handler(async ({ context, data }): Promise<Out<"exportMonthCsv">> => {
    const { loadBudgetData } = await import("@/server/budget-data.server");
    const { monthCsvRows, toCsv } = await import("@/core/budget/csv");
    const budget = await loadBudgetData(
      context.sql,
      context.userId,
      data.month,
    );
    return {
      filename: `orcamento-${data.month}.csv`,
      content: toCsv(monthCsvRows(budget, data.month)),
    };
  });
