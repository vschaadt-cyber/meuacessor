/** Tela Notinhas: ler o QR code, registrar, ligar e excluir. */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/server/middleware";

export interface ReceiptItem {
  descricao: string;
  quantidade?: number;
  valor: number;
}
export interface ReceiptOption {
  id: string;
  date: string;
  description: string;
  amount: number;
  account: string;
}
export interface ReceiptView {
  id: string;
  merchant: string;
  issued_on: string;
  total: number;
  payment: string;
  items: ReceiptItem[];
  entry: ReceiptOption | null;
  /** Lançamentos possíveis, quando a nota ainda não está ligada. */
  options: ReceiptOption[];
}

export const listReceipts = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<ReceiptView[]> => {
    const { sql, userId } = context;
    const { findCandidates } = await import("@/server/receipts.server");
    const rows = await sql`
      SELECT r.*, e.date AS e_date, e.description AS e_description, e.amount AS e_amount, a.name AS e_account
      FROM fin_receipts r
      LEFT JOIN fin_entries e ON e.id = r.entry_id
      LEFT JOIN fin_accounts a ON a.id = e.account_id
      WHERE r.user_id = ${userId} ORDER BY r.issued_on DESC, r.created_at DESC LIMIT 200`;
    return Promise.all(
      rows.map(async (r) => ({
        id: r.id,
        merchant: r.merchant,
        issued_on: r.issued_on,
        total: r.total,
        payment: r.payment,
        items: r.items,
        entry: r.entry_id
          ? {
              id: r.entry_id,
              date: r.e_date,
              description: r.e_description,
              amount: r.e_amount,
              account: r.e_account,
            }
          : null,
        options: r.entry_id
          ? []
          : (await findCandidates(sql, userId, r as never))
              .slice(0, 10)
              .map(({ id, date, description, amount, account }) => ({
                id,
                date,
                description,
                amount,
                account,
              })),
      })),
    );
  });

export const receiptPhotoEnabled = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async () => {
    const { photoAiEnabled } = await import("@/server/ai.server");
    return photoAiEnabled();
  });

/** O que já dá para preencher a partir do QR code e, se a IA estiver ligada, da foto. */
export const prepareReceipt = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((i: { qr: string | null; photo?: string }) =>
    z
      .object({
        qr: z.string().max(600).nullable(),
        photo: z
          .string()
          .max(6_000_000)
          .regex(/^[A-Za-z0-9+/=]+$/)
          .optional(),
      })
      .parse(i),
  )
  .handler(async ({ context, data }) => {
    const { prepare } = await import("@/server/receipt-read.server");
    return prepare(context.sql, context.userId, data);
  });

const receiptInput = z.object({
  key: z.string().max(600).nullable(),
  merchant: z.string().trim().min(1, "Informe a loja").max(100),
  issued_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Informe a data"),
  total: z.number().finite().positive("Informe o total").max(1e7),
  payment: z.enum(["credito", "debito", "pix", "dinheiro", "outro"]),
  category: z.string().max(60).nullable(),
  entity: z.enum(["pessoal", "archer", "luminare"]).nullable(),
  items: z
    .array(
      z.object({
        descricao: z.string().max(200),
        quantidade: z.number().finite().positive().optional(),
        valor: z.number().finite().min(0).max(1e7),
      }),
    )
    .max(150),
});

export const saveReceipt = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((i: z.infer<typeof receiptInput>) => receiptInput.parse(i))
  .handler(async ({ context, data }) => {
    const { sql, userId } = context;
    const { lockUser, registerReceipt } =
      await import("@/server/receipts.server");
    const { parseAccessKey } = await import("@/core/receipts/nfce");
    const { cleanText } = await import("@/core/mcp/sanitize");
    const key = data.key ? parseAccessKey(data.key) : null;
    if (data.key && !key) throw new Error("A chave da nota não confere.");
    const res = await sql.begin(async (tx) => {
      await lockUser(tx as never, userId);
      return registerReceipt(tx as never, userId, {
        accessKey: key?.key ?? null,
        merchant: cleanText(data.merchant, 100) || "Loja",
        issuedOn: data.issued_on,
        total: data.total,
        payment: data.payment,
        installments: 1,
        items: data.items
          .map((i) => ({ ...i, descricao: cleanText(i.descricao, 100) }))
          .filter((i) => i.descricao),
        category: data.category,
        entity: data.entity,
      });
    });
    return { status: res.status };
  });

export const linkReceiptEntry = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((i: { receipt: string; entry: string }) =>
    z.object({ receipt: z.string().uuid(), entry: z.string().uuid() }).parse(i),
  )
  .handler(async ({ context, data }) => {
    const { sql, userId } = context;
    const { attachReceipt, lockUser } =
      await import("@/server/receipts.server");
    await sql.begin(async (tx) => {
      await lockUser(tx as never, userId);
      await attachReceipt(tx as never, userId, data.receipt, data.entry);
    });
    return { ok: true };
  });

/** Apaga só a nota; o gasto continua no extrato. */
export const deleteReceipt = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((i: { id: string }) =>
    z.object({ id: z.string().uuid() }).parse(i),
  )
  .handler(async ({ context, data }) => {
    await context.sql`DELETE FROM fin_receipts WHERE id = ${data.id} AND user_id = ${context.userId}`;
    return { ok: true };
  });
