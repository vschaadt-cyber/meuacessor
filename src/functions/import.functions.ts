import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/server/middleware";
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
  .middleware([requireAuth])
  .inputValidator((i: unknown) => InputSchema.parse(i))
  .handler(async ({ context, data }) => {
    const { sql, userId } = context;
    const referenceMonth = data.due_date.slice(0, 7);

    const [account] = await sql`
      SELECT id, name, kind, default_entity FROM fin_accounts WHERE id = ${data.account_id} AND user_id = ${userId}`;
    if (!account) throw new Error("Cartão não encontrado");
    if (account.kind !== "card")
      throw new Error("Escolha um cartão para importar a fatura.");

    return sql.begin(async (tx) => {
      const [bill] = await tx`
      INSERT INTO fin_bills (user_id, account_id, reference_month, origin, due_date, total)
      VALUES (${userId}, ${data.account_id}, ${referenceMonth}, 'file', ${data.due_date}, ${data.total})
      ON CONFLICT (user_id, account_id, reference_month, origin)
      DO UPDATE SET due_date = EXCLUDED.due_date, total = EXCLUDED.total
      RETURNING id`;

      await tx`DELETE FROM fin_entries WHERE user_id = ${userId} AND bill_id = ${bill.id} AND origin = 'file'`;

      const rules = await tx`SELECT * FROM fin_rules WHERE user_id = ${userId}`;

      const rows = data.items.map((it) => {
        const c = classifyEntry(
          {
            description: it.description,
            description_raw: it.raw,
            category: it.category,
            entity: account.default_entity as never,
          },
          account as never,
          [...rules] as never,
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

      await tx`INSERT INTO fin_entries ${tx(rows)}`;

      return {
        billId: bill.id as string,
        referenceMonth,
        inserted: rows.length,
      };
    });
  });
