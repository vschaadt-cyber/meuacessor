import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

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

export const getMonthBills = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ month: MONTH }).parse(i))
  .handler(async ({ context, data }): Promise<MonthBill[]> => {
    const { data: rows, error } = await context.supabase.rpc("fin_month_bills", { p_month: data.month });
    if (error) throw new Error(error.message);
    return (rows ?? []) as never;
  });

export const setBillPaid = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ id: z.string().uuid(), paid: z.boolean() }).parse(i))
  .handler(async ({ context, data }) => {
    const { error } = await context.supabase
      .from("fin_bills")
      .update({ paid: data.paid, paid_at: data.paid ? new Date().toISOString() : null })
      .eq("id", data.id)
      .eq("user_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const setRecurringPaid = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) =>
    z.object({ recurring_id: z.string().uuid(), month: MONTH, paid: z.boolean(), amount: z.number().nullable().optional() }).parse(i),
  )
  .handler(async ({ context, data }) => {
    const { error } = await context.supabase
      .from("fin_recurring_payments")
      .upsert(
        {
          user_id: context.userId,
          recurring_id: data.recurring_id,
          month: data.month,
          paid: data.paid,
          paid_at: data.paid ? new Date().toISOString() : null,
          amount: data.amount ?? null,
        },
        { onConflict: "recurring_id,month" },
      );
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const listRecurring = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<RecurringRow[]> => {
    const { data, error } = await context.supabase
      .from("fin_recurring")
      .select("id,description,amount,due_day,category,entity,payment_method,match_key,starts_on,ends_on,active,notes")
      .eq("user_id", context.userId)
      .order("active", { ascending: false })
      .order("due_day");
    if (error) throw new Error(error.message);
    return (data ?? []) as never;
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
  ends_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  active: z.boolean(),
  notes: z.string().max(500).nullable(),
});

export const saveRecurring = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => RecurringInput.parse(i))
  .handler(async ({ context, data }) => {
    const { id, ...row } = data;
    const { supabase, userId } = context;
    const { error } = id
      ? await supabase.from("fin_recurring").update(row).eq("id", id).eq("user_id", userId)
      : await supabase.from("fin_recurring").insert({ ...row, user_id: userId });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteRecurring = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ id: z.string().uuid() }).parse(i))
  .handler(async ({ context, data }) => {
    const { error } = await context.supabase
      .from("fin_recurring")
      .delete()
      .eq("id", data.id)
      .eq("user_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
