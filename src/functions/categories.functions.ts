import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { uniqueSlug, type LedgerCategory } from "@/core/ledger/categories";

const groupSchema = z.enum(["essencial", "estilo_vida", "financeiro", "outros"]);
const kindSchema = z.enum(["expense", "income"]);

const saveSchema = z.object({
  id: z.string().uuid().optional(),
  label: z.string().trim().min(1, "Informe um nome").max(40),
  kind: kindSchema,
  group_key: groupSchema,
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  icon: z.string().min(1).max(40),
  monthly_budget: z.number().positive().nullable(),
  counts_as_spending: z.boolean(),
});

export type SaveCategoryInput = z.infer<typeof saveSchema>;

export const getCategories = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<LedgerCategory[]> => {
    const { supabase, userId } = context;
    const { data, error } = await supabase
      .from("fin_categories")
      .select(
        "id,slug,label,color,icon,group_key,counts_as_spending,kind,monthly_budget,is_system,active,sort_order",
      )
      .eq("user_id", userId)
      .order("sort_order");
    if (error) throw new Error(error.message);
    return (data ?? []).map((c) => ({ ...c, monthly_budget: c.monthly_budget == null ? null : Number(c.monthly_budget) })) as never;
  });

export const saveCategory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: SaveCategoryInput) => saveSchema.parse(input))
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const patch = {
      label: data.label,
      kind: data.kind,
      group_key: data.group_key,
      color: data.color,
      icon: data.icon,
      monthly_budget: data.monthly_budget,
      counts_as_spending: data.counts_as_spending,
    };

    if (data.id) {
      const { data: updated, error } = await supabase
        .from("fin_categories")
        .update(patch as never)
        .eq("id", data.id)
        .eq("user_id", userId)
        .select("id,slug")
        .single();
      if (error) throw new Error(error.message);
      return { ok: true, id: data.id, slug: updated?.slug as string };
    }

    const { data: existing, error: readErr } = await supabase
      .from("fin_categories")
      .select("slug")
      .eq("user_id", userId);
    if (readErr) throw new Error(readErr.message);

    const slug = uniqueSlug(data.label, (existing ?? []).map((c) => c.slug));
    const { data: created, error } = await supabase
      .from("fin_categories")
      .insert({ ...patch, user_id: userId, slug, active: true, is_system: false, sort_order: 500 } as never)
      .select("id,slug")
      .single();
    if (error) throw new Error(error.message);
    return { ok: true, id: created?.id as string, slug: (created?.slug as string) ?? slug };
  });

export const setCategoryActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; active: boolean }) => input)
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { error } = await supabase
      .from("fin_categories")
      .update({ active: data.active } as never)
      .eq("id", data.id)
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Quantos lançamentos usam a categoria (para decidir entre excluir e mover). */
export const countCategoryUsage = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { slug: string }) => input)
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { count, error } = await supabase
      .from("fin_entries")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("category", data.slug);
    if (error) throw new Error(error.message);
    return { count: count ?? 0 };
  });

/** Exclui; se `moveTo` vier, primeiro move os lançamentos para a outra categoria. */
export const deleteCategory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; slug: string; moveTo?: string | null }) => input)
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;

    if (data.moveTo) {
      const { error: moveErr } = await supabase
        .from("fin_entries")
        .update({ category: data.moveTo } as never)
        .eq("user_id", userId)
        .eq("category", data.slug);
      if (moveErr) throw new Error(moveErr.message);
    }

    const { error } = await supabase.from("fin_categories").delete().eq("id", data.id).eq("user_id", userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Move lançamentos de uma categoria para outra, sem tocar nos demais campos. */
export const moveEntriesToCategory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { from: string; to: string }) => input)
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { error } = await supabase
      .from("fin_entries")
      .update({ category: data.to } as never)
      .eq("user_id", userId)
      .eq("category", data.from);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
