import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { classifyEntry } from "@/core/ledger/classify";

const ItemSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description: z.string().min(1).max(200),
  raw: z.string().max(400).nullable(),
  amount: z.number().positive(),
  category: z.string().min(1).max(60),
  installment_number: z.number().int().positive().nullable(),
  total_installments: z.number().int().positive().nullable(),
});

const InputSchema = z.object({
  account_id: z.string().uuid(),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  total: z.number().nonnegative(),
  items: z.array(ItemSchema).min(1),
});

/**
 * Importa uma fatura de cartão a partir do PDF já extraído.
 * A fatura é indexada pelo mês do VENCIMENTO; reimportar substitui
 * os lançamentos de arquivo daquela fatura em vez de duplicar.
 */
export const importCardBill = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => InputSchema.parse(i))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const referenceMonth = data.due_date.slice(0, 7);

    const { data: account, error: accErr } = await supabase
      .from("fin_accounts")
      .select("id,name,kind,default_entity")
      .eq("id", data.account_id)
      .eq("user_id", userId)
      .single();
    if (accErr) throw new Error(accErr.message);
    if (account.kind !== "card") throw new Error("Escolha um cartão para importar a fatura.");

    const { data: bill, error: billErr } = await supabase
      .from("fin_bills")
      .upsert(
        {
          user_id: userId,
          account_id: data.account_id,
          reference_month: referenceMonth,
          origin: "file",
          due_date: data.due_date,
          total: data.total,
        },
        { onConflict: "user_id,account_id,reference_month,origin" },
      )
      .select("id")
      .single();
    if (billErr) throw new Error(`fatura: ${billErr.message}`);

    const { error: delErr } = await supabase
      .from("fin_entries")
      .delete()
      .eq("user_id", userId)
      .eq("bill_id", bill.id)
      .eq("origin", "file");
    if (delErr) throw new Error(`limpeza: ${delErr.message}`);

    const { data: rules, error: rulesErr } = await supabase
      .from("fin_rules")
      .select("*")
      .eq("user_id", userId);
    if (rulesErr) throw new Error(`regras: ${rulesErr.message}`);

    const rows = data.items.map((it) => {
      const c = classifyEntry(
        { description: it.description, description_raw: it.raw, category: it.category, entity: account.default_entity as never },
        account as never,
        (rules ?? []) as never,
      );
      return {
        user_id: userId,
        account_id: data.account_id,
        bill_id: bill.id,
        date: it.date,
        description: c.description ?? it.description,
        description_raw: it.raw ?? it.description,
        amount: -Math.abs(it.amount),
        flow: "expense",
        category: c.category || "outros",
        entity: c.entity,
        status: c.status,
        origin: "file",
        reference_month: referenceMonth,
        installment_number: it.installment_number,
        total_installments: it.total_installments,
      };
    });

    const { error: insErr } = await supabase.from("fin_entries").insert(rows);
    if (insErr) throw new Error(`lançamentos: ${insErr.message}`);

    return { billId: bill.id, referenceMonth, inserted: rows.length };
  });
