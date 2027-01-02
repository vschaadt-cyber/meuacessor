/** Falta de dinheiro, gastos a classificar e tetos sugeridos. */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/server/middleware";
import type { CashOutlook } from "@/core/ledger/outlook";
import type { ReviewGroup } from "@/core/ledger/review";
import type { CeilingPlan } from "@/core/budget/suggest";

const IDS = z.array(z.string().uuid()).min(1).max(1000);

export const getCashOutlook = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<CashOutlook> => {
    const { loadCashOutlook } = await import("@/server/outlook.server");
    return loadCashOutlook(context.sql, context.userId);
  });

export const getReviewGroups = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<ReviewGroup[]> => {
    const { loadReviewGroups } = await import("@/server/review.server");
    return loadReviewGroups(context.sql, context.userId);
  });

export const saveReviewGroup = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((i: unknown) =>
    z
      .object({
        ids: IDS,
        key: z.string().max(200),
        category: z.string().min(1).max(60),
        entity: z.enum(["pessoal", "archer", "luminare"]),
        name: z
          .string()
          .trim()
          .max(160)
          .nullable()
          .transform((v) => v || null),
        asExpense: z.boolean(),
      })
      .parse(i),
  )
  .handler(async ({ context, data }): Promise<{ changed: number }> => {
    const { classifyGroup } = await import("@/server/review.server");
    return { changed: await classifyGroup(context.sql, context.userId, data) };
  });

export const dismissWithdrawal = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((i: unknown) => z.object({ ids: IDS }).parse(i))
  .handler(async ({ context, data }): Promise<{ ok: true }> => {
    const { keepAsTransfer } = await import("@/server/review.server");
    await keepAsTransfer(context.sql, context.userId, data.ids);
    return { ok: true };
  });

export const getCeilingPlan = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<CeilingPlan> => {
    const { loadBudgetData } = await import("@/server/budget-data.server");
    const { suggestCeilings } = await import("@/core/budget/suggest");
    return suggestCeilings(await loadBudgetData(context.sql, context.userId));
  });

export const applyCeilings = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((i: unknown) =>
    z
      .object({
        ceilings: z
          .array(
            z.object({
              category_id: z.string().uuid(),
              monthly_budget: z.number().finite().positive().max(1e9),
            }),
          )
          .min(1)
          .max(100),
      })
      .parse(i),
  )
  .handler(async ({ context, data }): Promise<{ ok: true }> => {
    const { sql, userId } = context;
    await sql.begin(async (tx) => {
      for (const c of data.ceilings) {
        await tx`UPDATE fin_categories SET monthly_budget = ${c.monthly_budget}
                 WHERE id = ${c.category_id} AND user_id = ${userId}`;
      }
    });
    return { ok: true };
  });
