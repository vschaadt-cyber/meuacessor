/**
 * Notinhas: guarda a nota e liga ao lançamento que já veio do banco. A nota nunca cria gasto de
 * cartão, débito ou Pix (o banco traz); só dinheiro vira lançamento, pelo conector.
 */
import {
  candidatesFor,
  DAYS_AFTER,
  DAYS_BEFORE,
  pickEntry,
  type EntryCandidate,
  type Payment,
} from "@/core/receipts/match";
import { applyEntryPatch } from "./entry-update.server";
import type { Sql } from "./db.server";

export interface ReceiptRow {
  id: string;
  access_key: string | null;
  merchant: string;
  issued_on: string;
  total: number;
  payment: Payment;
  installments: number;
  items: { descricao: string; quantidade?: number; valor: number }[];
  category: string | null;
  entity: string | null;
  entry_id: string | null;
}

export interface BankEntry extends EntryCandidate {
  account: string;
}

/** Uma escrita de notas por vez por usuário (mesma trava das escritas do conector). */
export const lockUser = (tx: Sql, userId: string) =>
  tx`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 0))`;

/** Lançamentos do banco que batem com a nota e ainda não têm outra nota. */
export async function findCandidates(
  sql: Sql,
  userId: string,
  r: ReceiptRow,
): Promise<BankEntry[]> {
  const rows = await sql<BankEntry[]>`
    SELECT e.id, e.date, e.amount, a.kind AS account_kind, a.name AS account,
           concat_ws(' ', e.description, e.description_raw) AS description,
           e.installment_number, e.total_installments
    FROM fin_entries e JOIN fin_accounts a ON a.id = e.account_id
    WHERE e.user_id = ${userId} AND e.superseded = false AND e.flow = 'expense' AND e.amount < 0
      AND e.origin IN ('pluggy', 'file')
      AND e.date BETWEEN ${r.issued_on}::date - ${DAYS_BEFORE}::int AND ${r.issued_on}::date + ${DAYS_AFTER}::int
      AND NOT EXISTS (SELECT 1 FROM fin_receipts n WHERE n.entry_id = e.id)
    ORDER BY e.date, e.id`;
  return candidatesFor(r, [...rows]);
}

/** Liga a nota ao lançamento e leva a categoria e a entidade que o dono informou. */
export async function linkReceipt(
  sql: Sql,
  userId: string,
  r: ReceiptRow,
  entryId: string,
): Promise<void> {
  await sql`UPDATE fin_receipts SET entry_id = ${entryId} WHERE id = ${r.id} AND user_id = ${userId}`;
  const [e] = await sql<{ manual_fields: string[] | null }[]>`
    SELECT manual_fields FROM fin_entries WHERE id = ${entryId} AND user_id = ${userId}`;
  // O que o dono já corrigiu no lançamento vale mais que o palpite da nota.
  const manual = e?.manual_fields ?? [];
  const patch = {
    ...(r.category && !manual.includes("category")
      ? { category: r.category }
      : {}),
    ...(r.entity && !manual.includes("entity") ? { entity: r.entity } : {}),
  };
  if (Object.keys(patch).length)
    await applyEntryPatch(sql, userId, entryId, patch, false);
}

/** Conta manual "Dinheiro", criada na primeira vez. Chamar dentro da trava. */
export async function cashAccount(sql: Sql, userId: string): Promise<string> {
  const [found] = await sql`
    SELECT id FROM fin_accounts
    WHERE user_id = ${userId} AND active AND origin = 'manual' AND lower(name) = 'dinheiro'
    ORDER BY created_at LIMIT 1`;
  if (found) return found.id;
  const [created] = await sql`
    INSERT INTO fin_accounts (user_id, kind, name, origin)
    VALUES (${userId}, 'bank', 'Dinheiro', 'manual') RETURNING id`;
  return created.id;
}

export async function insertManualExpense(
  sql: Sql,
  userId: string,
  e: {
    account: string;
    date: string;
    amount: number;
    description: string;
    category: string;
    entity: string;
  },
): Promise<string> {
  const [row] = await sql`
    INSERT INTO fin_entries ${sql({
      user_id: userId,
      account_id: e.account,
      date: e.date,
      description: e.description,
      description_raw: e.description,
      amount: e.amount,
      flow: "expense",
      category: e.category,
      entity: e.entity,
      status: "classified",
      origin: "manual",
      reference_month: e.date.slice(0, 7),
      manual_fields: ["description", "category", "entity", "flow", "amount"],
    })}
    RETURNING id`;
  return row.id;
}

/** Erro cuja mensagem pode ser mostrada ao dono. */
export class ReceiptError extends Error {}

/** Liga a nota ao lançamento que o dono escolheu (ou troca uma ligação errada). */
export async function attachReceipt(
  sql: Sql,
  userId: string,
  receiptId: string,
  entryId: string,
): Promise<{ receipt: ReceiptRow; entry: BankEntry }> {
  const [receipt] = await sql<ReceiptRow[]>`
    SELECT * FROM fin_receipts WHERE id = ${receiptId} AND user_id = ${userId}`;
  if (!receipt) throw new ReceiptError("Nota não encontrada.");
  const [entry] = await sql<(BankEntry & { taken: boolean })[]>`
    SELECT e.id, e.date, e.description, e.amount, c.name AS account,
           EXISTS (SELECT 1 FROM fin_receipts n WHERE n.entry_id = e.id AND n.id <> ${receipt.id}) AS taken
    FROM fin_entries e JOIN fin_accounts c ON c.id = e.account_id
    WHERE e.id = ${entryId} AND e.user_id = ${userId} AND e.superseded = false`;
  if (!entry) throw new ReceiptError("Lançamento não encontrado.");
  if (entry.amount >= 0)
    throw new ReceiptError("Esse lançamento é uma entrada, não um gasto.");
  if (entry.taken)
    throw new ReceiptError("Esse lançamento já tem outra notinha.");
  await linkReceipt(sql, userId, receipt, entry.id);
  return { receipt, entry };
}

export interface NewReceipt {
  accessKey: string | null;
  merchant: string;
  issuedOn: string;
  total: number;
  payment: Payment;
  installments: number;
  items: ReceiptRow["items"];
  category: string | null;
  entity: string | null;
}

export type ReceiptStatus =
  | "ligada"
  | "lancada_em_dinheiro"
  | "escolher_lancamento"
  | "esperando_o_banco"
  | "ja_registrada";

/** Registra a nota e tenta ligá-la. Chamar dentro da trava do usuário (lockUser). */
export async function registerReceipt(
  sql: Sql,
  userId: string,
  n: NewReceipt,
): Promise<{
  status: ReceiptStatus;
  receipt: ReceiptRow;
  entry?: BankEntry;
  options?: BankEntry[];
}> {
  const total = Math.round(n.total * 100) / 100;
  // Com chave, a nota é única. Se um dos lados não tem chave, vale loja, data e total.
  const [dup] = await sql<ReceiptRow[]>`
    SELECT * FROM fin_receipts WHERE user_id = ${userId}
      AND (access_key = ${n.accessKey}
           OR ((access_key IS NULL OR ${n.accessKey === null}) AND issued_on = ${n.issuedOn}
               AND total = ${total} AND lower(merchant) = lower(${n.merchant})))
    LIMIT 1`;
  if (dup) return { status: "ja_registrada", receipt: dup };

  const [receipt] = await sql<ReceiptRow[]>`
    INSERT INTO fin_receipts ${sql({
      user_id: userId,
      access_key: n.accessKey,
      merchant: n.merchant,
      issued_on: n.issuedOn,
      total,
      payment: n.payment,
      installments: n.installments,
      items: sql.json(n.items as never) as never,
      category: n.category,
      entity: n.entity,
    })} RETURNING *`;

  if (n.payment === "dinheiro") {
    const entry = await insertManualExpense(sql, userId, {
      account: await cashAccount(sql, userId),
      date: n.issuedOn,
      amount: -total,
      description: n.merchant,
      category: n.category ?? "outros",
      entity: n.entity ?? "pessoal",
    });
    await sql`UPDATE fin_receipts SET entry_id = ${entry} WHERE id = ${receipt.id}`;
    return { status: "lancada_em_dinheiro", receipt };
  }
  const options = await findCandidates(sql, userId, receipt);
  const pick = pickEntry(receipt, options);
  if (pick) {
    await linkReceipt(sql, userId, receipt, pick.id);
    return { status: "ligada", receipt, entry: pick };
  }
  return options.length
    ? { status: "escolher_lancamento", receipt, options: options.slice(0, 10) }
    : { status: "esperando_o_banco", receipt };
}

/** Depois de cada sincronização: liga as notas que esperavam o banco. */
export async function linkPendingReceipts(
  sql: Sql,
  userId: string,
): Promise<number> {
  return sql.begin(async (t) => {
    const tx = t as unknown as Sql;
    await lockUser(tx, userId);
    const pending = await tx<ReceiptRow[]>`
      SELECT * FROM fin_receipts
      WHERE user_id = ${userId} AND entry_id IS NULL AND payment <> 'dinheiro'
        AND issued_on > current_date - 90
      ORDER BY issued_on, created_at`;
    // Todas as opções antes de ligar: duas notas iguais disputando um lançamento ficam para o dono.
    const options = new Map<string, BankEntry[]>();
    for (const r of pending)
      options.set(r.id, await findCandidates(tx, userId, r));
    const picks = pending.map((r) => ({
      r,
      pick: pickEntry(r, options.get(r.id)!),
    }));
    let linked = 0;
    for (const { r, pick } of picks) {
      if (!pick || picks.filter((p) => p.pick?.id === pick.id).length > 1)
        continue;
      await linkReceipt(tx, userId, r, pick.id);
      linked++;
    }
    return linked;
  }) as Promise<number>;
}
