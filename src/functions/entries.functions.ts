import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const EntryInput = z.object({
  account_id: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description: z.string().min(1).max(160),
  amount: z.number().positive(),
  flow: z.enum(["expense", "income"]),
  category: z.string().min(1).max(60),
  entity: z.enum(["pessoal", "archer", "luminare"]),
});

/** Lançamento manual: entra já classificado, nunca projetado. */
export const createManualEntry = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => EntryInput.parse(i))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const amount = data.flow === "expense" ? -Math.abs(data.amount) : Math.abs(data.amount);
    const { data: row, error } = await supabase
      .from("fin_entries")
      .insert({
        user_id: userId,
        account_id: data.account_id,
        date: data.date,
        description: data.description,
        description_raw: data.description,
        amount,
        flow: data.flow,
        category: data.category,
        entity: data.entity,
        status: "classified",
        origin: "manual",
        reference_month: data.date.slice(0, 7),
        manual_fields: ["description", "category", "entity", "flow", "amount"],
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { id: row.id };
  });

export const deleteManualEntry = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ id: z.string().uuid() }).parse(i))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { data: row, error: readErr } = await supabase
      .from("fin_entries")
      .select("id,origin")
      .eq("id", data.id)
      .eq("user_id", userId)
      .single();
    if (readErr) throw new Error(readErr.message);
    if (row.origin !== "manual") throw new Error("Só lançamentos manuais podem ser excluídos.");
    const { error } = await supabase.from("fin_entries").delete().eq("id", data.id).eq("user_id", userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
