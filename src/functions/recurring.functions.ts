import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/server/middleware";
import type { MonthBill } from "@/server/bills.server";

export type { MonthBill };

export interface RecurringRow {
  id: string;
  description: string;
  amount: number;
  due_day: number;
  category: string;
  entity: string;
  payment_method: string;
  match_key: string | null;
  starts_on: string;
  ends_on: string | null;
  active: boolean;
  notes: string | null;
  amount_varies: boolean;
  payment_key: string | null;
}

const MONTH = z.string().regex(/^\d{4}-\d{2}$/);

/** Contas do mês: faturas de cartão que vencem no mês + recorrentes ativos. */
export const getMonthBills = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .inputValidator((i: unknown) => z.object({ month: MONTH }).parse(i))
  .handler(async ({ context, data }): Promise<MonthBill[]> => {
    const { loadMonthBills } = await import("@/server/bills.server");
    return loadMonthBills(context.sql, context.userId, data.month);
  });

export const setBillPaid = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((i: unknown) =>
    z.object({ id: z.string().uuid(), paid: z.boolean() }).parse(i),
  )
  .handler(async ({ context, data }) => {
    const { markBillPaid } = await import("@/server/bills.server");
    await markBillPaid(context.sql, context.userId, data.id, data.paid);
    return { ok: true };
  });

export const setRecurringPaid = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((i: unknown) =>
    z
      .object({
        recurring_id: z.string().uuid(),
        month: MONTH,
        paid: z.boolean(),
        amount: z.number().nullable().optional(),
      })
      .parse(i),
  )
  .handler(async ({ context, data }) => {
    const { markRecurringPaid } = await import("@/server/bills.server");
    await markRecurringPaid(context.sql, context.userId, data);
    return { ok: true };
  });

/** Valor e boleto de uma conta fixa em um mês, sem marcar como paga. */
export const saveRecurringMonth = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((i: unknown) =>
    z
      .object({
        recurring_id: z.string().uuid(),
        month: MONTH,
        amount: z.number().positive().nullable(),
        boleto_code: z.string().regex(/^\d{47,48}$/).nullable(),
      })
      .parse(i),
  )
  .handler(async ({ context, data }) => {
    const { setRecurringMonth } = await import("@/server/bills.server");
    await setRecurringMonth(context.sql, context.userId, data);
    return { ok: true };
  });

export const listRecurring = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<RecurringRow[]> => {
    const { sql, userId } = context;
    const rows = await sql`
      SELECT id, description, amount, due_day, category, entity, payment_method, match_key, starts_on, ends_on, active, notes,
        amount_varies, payment_key
      FROM fin_recurring WHERE user_id = ${userId}
      ORDER BY active DESC, due_day`;
    return [...rows] as never;
  });

const RecurringInput = z.object({
  id: z.string().uuid().optional(),
  description: z.string().min(1).max(120),
  amount: z.number().positive(),
  due_day: z.number().int().min(1).max(31),
  category: z.string().min(1).max(60),
  entity: z.enum(["pessoal", "archer", "luminare"]),
  payment_method: z.enum(["pix", "boleto", "dinheiro", "debito", "cartao"]),
  match_key: z.string().max(120).nullable(),
  starts_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  ends_on: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  active: z.boolean(),
  notes: z.string().max(500).nullable(),
  amount_varies: z.boolean(),
  payment_key: z.string().max(140).nullable(),
});

export const saveRecurring = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((i: unknown) => RecurringInput.parse(i))
  .handler(async ({ context, data }) => {
    const { id, ...row } = data;
    const { sql, userId } = context;
    if (id) {
      await sql`UPDATE fin_recurring SET ${sql(row)} WHERE id = ${id} AND user_id = ${userId}`;
    } else {
      await sql`INSERT INTO fin_recurring ${sql({ ...row, user_id: userId })}`;
    }
    return { ok: true };
  });

export const deleteRecurring = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((i: unknown) => z.object({ id: z.string().uuid() }).parse(i))
  .handler(async ({ context, data }) => {
    const { sql, userId } = context;
    await sql`DELETE FROM fin_recurring WHERE id = ${data.id} AND user_id = ${userId}`;
    return { ok: true };
  });
