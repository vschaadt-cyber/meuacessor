import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/server/middleware";
import { todayLocal } from "@/core/budget/time";

export interface MonthBill {
  kind: "fatura" | "recorrente";
  ref_id: string;
  description: string;
  account: string | null;
  entity: string;
  due_date: string | null;
  amount: number;
  paid: boolean;
  paid_at: string | null;
  matched_entry_id: string | null;
}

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
}

const MONTH = z.string().regex(/^\d{4}-\d{2}$/);

/**
 * Contas do mês: faturas de cartão que vencem no mês + recorrentes ativos.
 * Um recorrente conta como pago se foi marcado à mão ou se existe uma saída
 * no mês cuja descrição contém o `match_key` dele.
 */
export const getMonthBills = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .inputValidator((i: unknown) => z.object({ month: MONTH }).parse(i))
  .handler(async ({ context, data }): Promise<MonthBill[]> => {
    const { sql, userId } = context;
    const start = `${data.month}-01`;
    const [y, m] = data.month.split("-").map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const end = `${data.month}-${String(lastDay).padStart(2, "0")}`;

    const bills = await sql`
      SELECT b.id, b.due_date, b.total, b.paid, b.paid_at, a.name AS account, a.default_entity
      FROM fin_bills b JOIN fin_accounts a ON a.id = b.account_id
      WHERE b.user_id = ${userId} AND b.superseded = false
        AND b.due_date BETWEEN ${start} AND ${end}
      ORDER BY b.due_date`;

    const recurring = await sql`
      SELECT r.*, p.paid AS p_paid, p.paid_at AS p_paid_at, p.amount AS p_amount, p.entry_id AS p_entry_id,
        (SELECT e.id FROM fin_entries e
          WHERE e.user_id = r.user_id AND e.superseded = false AND e.amount < 0
            AND e.date BETWEEN ${start} AND ${end}
            AND r.match_key IS NOT NULL AND r.match_key <> ''
            AND (e.description ILIKE '%' || r.match_key || '%' OR e.description_raw ILIKE '%' || r.match_key || '%')
          ORDER BY e.date LIMIT 1) AS auto_entry_id
      FROM fin_recurring r
      LEFT JOIN fin_recurring_payments p ON p.recurring_id = r.id AND p.month = ${data.month}
      WHERE r.user_id = ${userId} AND r.active
        AND r.starts_on <= ${end} AND (r.ends_on IS NULL OR r.ends_on >= ${start})
      ORDER BY r.due_day`;

    const out: MonthBill[] = bills.map((b) => ({
      kind: "fatura",
      ref_id: b.id,
      description: `Fatura ${b.account}`,
      account: b.account,
      entity: b.default_entity,
      due_date: b.due_date,
      amount: Math.abs(Number(b.total)),
      paid: b.paid,
      paid_at: b.paid_at,
      matched_entry_id: null,
    }));

    for (const r of recurring) {
      const day = Math.min(r.due_day as number, lastDay);
      const matched =
        (r.p_entry_id as string | null) ?? (r.auto_entry_id as string | null);
      out.push({
        kind: "recorrente",
        ref_id: r.id,
        description: r.description,
        account: null,
        entity: r.entity,
        due_date: `${data.month}-${String(day).padStart(2, "0")}`,
        amount: Number(r.p_amount ?? r.amount),
        paid: r.p_paid ?? !!matched,
        paid_at: r.p_paid_at ?? null,
        matched_entry_id: matched,
      });
    }
    return out.sort((a, b) =>
      (a.due_date ?? "").localeCompare(b.due_date ?? ""),
    );
  });

export const setBillPaid = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((i: unknown) =>
    z.object({ id: z.string().uuid(), paid: z.boolean() }).parse(i),
  )
  .handler(async ({ context, data }) => {
    const { sql, userId } = context;
    const paidAt = data.paid ? todayLocal() : null;
    await sql`UPDATE fin_bills SET paid = ${data.paid}, paid_at = ${paidAt} WHERE id = ${data.id} AND user_id = ${userId}`;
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
    const { sql, userId } = context;
    const [own] =
      await sql`SELECT id, match_key FROM fin_recurring WHERE id = ${data.recurring_id} AND user_id = ${userId}`;
    if (!own) throw new Error("Recorrente não encontrado");
    const paidAt = data.paid ? todayLocal() : null;
    // Liga o pagamento ao lançamento do banco, quando der para reconhecer pelo match_key:
    // é o que faz um aluguel pago por TED entrar no gasto do mês.
    let entryId: string | null = null;
    const key = (own.match_key as string | null)?.trim();
    if (data.paid && key) {
      const [y, m] = data.month.split("-").map(Number);
      const end = `${data.month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
      const [hit] = await sql`
        SELECT id FROM fin_entries e
        WHERE e.user_id = ${userId} AND e.superseded = false AND e.amount < 0
          AND e.date BETWEEN ${`${data.month}-01`} AND ${end}
          AND (position(lower(${key}) in lower(e.description)) > 0
               OR position(lower(${key}) in lower(coalesce(e.description_raw, ''))) > 0)
          AND NOT EXISTS (SELECT 1 FROM fin_recurring_payments p
                          WHERE p.entry_id = e.id AND p.recurring_id <> ${data.recurring_id})
        ORDER BY e.date LIMIT 1`;
      entryId = (hit?.id as string | undefined) ?? null;
    }
    await sql`
      INSERT INTO fin_recurring_payments (user_id, recurring_id, month, paid, paid_at, amount, entry_id)
      VALUES (${userId}, ${data.recurring_id}, ${data.month}, ${data.paid}, ${paidAt}, ${data.amount ?? null}, ${entryId})
      ON CONFLICT (recurring_id, month)
      DO UPDATE SET paid = EXCLUDED.paid, paid_at = EXCLUDED.paid_at, amount = EXCLUDED.amount,
        entry_id = EXCLUDED.entry_id`;
    return { ok: true };
  });

export const listRecurring = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<RecurringRow[]> => {
    const { sql, userId } = context;
    const rows = await sql`
      SELECT id, description, amount, due_day, category, entity, payment_method, match_key, starts_on, ends_on, active, notes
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
