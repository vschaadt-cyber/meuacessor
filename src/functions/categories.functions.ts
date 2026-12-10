import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/server/middleware";
import {
  FALLBACK_CATEGORIES,
  uniqueSlug,
  type LedgerCategory,
} from "@/core/ledger/categories";

const groupSchema = z.enum([
  "essencial",
  "estilo_vida",
  "financeiro",
  "outros",
]);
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

const CATEGORY_COLUMNS =
  "id, slug, label, color, icon, group_key, counts_as_spending, kind, monthly_budget, is_system, active, sort_order";

export const getCategories = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<LedgerCategory[]> => {
    const { sql, userId } = context;
    const list = () =>
      sql`SELECT ${sql.unsafe(CATEGORY_COLUMNS)} FROM fin_categories WHERE user_id = ${userId} ORDER BY sort_order`;
    let rows = await list();
    // Primeiro acesso: cria as categorias padrão.
    if (rows.length === 0) {
      const seed = FALLBACK_CATEGORIES.map(({ id: _id, ...c }) => ({
        ...c,
        user_id: userId,
      }));
      await sql`INSERT INTO fin_categories ${sql(seed)} ON CONFLICT (user_id, slug) DO NOTHING`;
      rows = await list();
    }
    return [...rows] as never;
  });

export const saveCategory = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((input: SaveCategoryInput) => saveSchema.parse(input))
  .handler(async ({ context, data }) => {
    const { sql, userId } = context;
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
      const [updated] = await sql`
        UPDATE fin_categories SET ${sql(patch)}
        WHERE id = ${data.id} AND user_id = ${userId}
        RETURNING id, slug`;
      if (!updated) throw new Error("Categoria não encontrada");
      return { ok: true, id: data.id, slug: updated.slug as string };
    }

    const existing =
      await sql`SELECT slug FROM fin_categories WHERE user_id = ${userId}`;
    const slug = uniqueSlug(
      data.label,
      existing.map((c) => c.slug as string),
    );
    const [created] = await sql`
      INSERT INTO fin_categories ${sql({ ...patch, user_id: userId, slug, active: true, is_system: false, sort_order: 500 })}
      RETURNING id, slug`;
    return {
      ok: true,
      id: created.id as string,
      slug: (created.slug as string) ?? slug,
    };
  });

export const setCategoryActive = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((input: { id: string; active: boolean }) => input)
  .handler(async ({ context, data }) => {
    const { sql, userId } = context;
    await sql`UPDATE fin_categories SET active = ${data.active} WHERE id = ${data.id} AND user_id = ${userId}`;
    return { ok: true };
  });

/** Quantos lançamentos usam a categoria (para decidir entre excluir e mover). */
export const countCategoryUsage = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .inputValidator((input: { slug: string }) => input)
  .handler(async ({ context, data }) => {
    const { sql, userId } = context;
    const [r] =
      await sql`SELECT count(*)::int AS count FROM fin_entries WHERE user_id = ${userId} AND category = ${data.slug}`;
    return { count: (r?.count as number) ?? 0 };
  });

/** Exclui; se `moveTo` vier, primeiro move os lançamentos para a outra categoria. */
export const deleteCategory = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator(
    (input: { id: string; slug: string; moveTo?: string | null }) => input,
  )
  .handler(async ({ context, data }) => {
    const { sql, userId } = context;
    await sql.begin(async (tx) => {
      if (data.moveTo) {
        await tx`UPDATE fin_entries SET category = ${data.moveTo} WHERE user_id = ${userId} AND category = ${data.slug}`;
      }
      await tx`DELETE FROM fin_categories WHERE id = ${data.id} AND user_id = ${userId}`;
    });
    return { ok: true };
  });

/** Move lançamentos de uma categoria para outra, sem tocar nos demais campos. */
export const moveEntriesToCategory = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((input: { from: string; to: string }) => input)
  .handler(async ({ context, data }) => {
    const { sql, userId } = context;
    await sql`UPDATE fin_entries SET category = ${data.to} WHERE user_id = ${userId} AND category = ${data.from}`;
    return { ok: true };
  });
