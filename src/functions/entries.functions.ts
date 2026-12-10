import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/server/middleware";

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
  .middleware([requireAuth])
  .inputValidator((i: unknown) => EntryInput.parse(i))
  .handler(async ({ context, data }) => {
    const { sql, userId } = context;
    const [acc] =
      await sql`SELECT id FROM fin_accounts WHERE id = ${data.account_id} AND user_id = ${userId}`;
    if (!acc) throw new Error("Conta não encontrada");
    const amount =
      data.flow === "expense" ? -Math.abs(data.amount) : Math.abs(data.amount);
    const [row] = await sql`
      INSERT INTO fin_entries ${sql({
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
      })}
      RETURNING id`;
    return { id: row.id };
  });

export const deleteManualEntry = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((i: unknown) => z.object({ id: z.string().uuid() }).parse(i))
  .handler(async ({ context, data }) => {
    const { sql, userId } = context;
    const [row] =
      await sql`SELECT id, origin FROM fin_entries WHERE id = ${data.id} AND user_id = ${userId}`;
    if (!row) throw new Error("Lançamento não encontrado");
    if (row.origin !== "manual")
      throw new Error("Só lançamentos manuais podem ser excluídos.");
    await sql`DELETE FROM fin_entries WHERE id = ${data.id} AND user_id = ${userId}`;
    return { ok: true };
  });
