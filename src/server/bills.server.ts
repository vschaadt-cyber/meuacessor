/** Contas do mês (faturas + recorrentes). Usado pelas telas e pelo conector do Claude. */
import { todayLocal } from "@/core/budget/time";
import type { Sql } from "./db.server";

/** Conta marcada: atualiza o evento no Google, sem segurar a resposta. */
const updateGoogle = (sql: Sql, userId: string) =>
  void import("./gsync/sync.server")
    .then((m) => m.syncInBackground(sql, userId))
    .catch(() => console.error("[google] não iniciou"));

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
  /** Conta de valor variável cujo valor deste mês ainda não se sabe. */
  estimated: boolean;
  payment_method: string | null;
  /** Chave Pix de quem recebe. */
  payment_key: string | null;
  /** Linha digitável do boleto deste mês. */
  boleto_code: string | null;
}

const monthRange = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    start: `${month}-01`,
    end: `${month}-${String(lastDay).padStart(2, "0")}`,
    lastDay,
  };
};

/**
 * Faturas de cartão que vencem no mês + recorrentes ativos.
 * Um recorrente conta como pago se foi marcado à mão ou se existe uma saída
 * no mês cuja descrição contém o `match_key` dele.
 */
export async function loadMonthBills(
  sql: Sql,
  userId: string,
  month: string,
): Promise<MonthBill[]> {
  const { start, end, lastDay } = monthRange(month);

  const bills = await sql`
    SELECT b.id, b.due_date, b.total, b.paid, b.paid_at, a.name AS account, a.default_entity
    FROM fin_bills b JOIN fin_accounts a ON a.id = b.account_id
    WHERE b.user_id = ${userId} AND b.superseded = false
      AND b.due_date BETWEEN ${start} AND ${end}
    ORDER BY b.due_date`;

  const recurring = await sql`
    SELECT r.*, p.paid AS p_paid, p.paid_at AS p_paid_at, p.amount AS p_amount, p.entry_id AS p_entry_id,
      p.boleto_code, auto.id AS auto_entry_id, auto.amount AS auto_amount, linked.amount AS linked_amount
    FROM fin_recurring r
    LEFT JOIN fin_recurring_payments p ON p.recurring_id = r.id AND p.month = ${month}
    LEFT JOIN fin_entries linked ON linked.id = p.entry_id
    LEFT JOIN LATERAL (SELECT e.id, e.amount FROM fin_entries e
        WHERE e.user_id = r.user_id AND e.superseded = false AND e.amount < 0
          AND e.date BETWEEN ${start} AND ${end}
          AND r.match_key IS NOT NULL AND r.match_key <> ''
          AND (e.description ILIKE '%' || r.match_key || '%' OR e.description_raw ILIKE '%' || r.match_key || '%')
        ORDER BY e.date LIMIT 1) auto ON true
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
    estimated: false,
    payment_method: null,
    payment_key: null,
    boleto_code: null,
  }));

  for (const r of recurring) {
    const day = Math.min(r.due_day as number, lastDay);
    const matched =
      (r.p_entry_id as string | null) ?? (r.auto_entry_id as string | null);
    // Valor do mês: o informado; se a conta varia, o que o banco debitou; senão, o cadastrado.
    const debited = r.amount_varies ? (r.linked_amount ?? r.auto_amount) : null;
    const known =
      r.p_amount ?? (debited == null ? null : Math.abs(Number(debited)));
    out.push({
      kind: "recorrente",
      ref_id: r.id,
      description: r.description,
      account: null,
      entity: r.entity,
      due_date: `${month}-${String(day).padStart(2, "0")}`,
      amount: Number(known ?? r.amount),
      paid: r.p_paid ?? !!matched,
      paid_at: r.p_paid_at ?? null,
      matched_entry_id: matched,
      estimated: !!r.amount_varies && known == null,
      payment_method: r.payment_method,
      payment_key: r.payment_key,
      boleto_code: r.boleto_code,
    });
  }
  return out.sort((a, b) => (a.due_date ?? "").localeCompare(b.due_date ?? ""));
}

/** false = fatura não existe para este usuário. */
export async function markBillPaid(
  sql: Sql,
  userId: string,
  id: string,
  paid: boolean,
): Promise<boolean> {
  const paidAt = paid ? todayLocal() : null;
  const rows = await sql`
    UPDATE fin_bills SET paid = ${paid}, paid_at = ${paidAt}
    WHERE id = ${id} AND user_id = ${userId} RETURNING id`;
  if (rows.length) updateGoogle(sql, userId);
  return rows.length > 0;
}

export async function markRecurringPaid(
  sql: Sql,
  userId: string,
  data: {
    recurring_id: string;
    month: string;
    paid: boolean;
    amount?: number | null;
  },
): Promise<void> {
  const [own] =
    await sql`SELECT id, match_key FROM fin_recurring WHERE id = ${data.recurring_id} AND user_id = ${userId}`;
  if (!own) throw new Error("Recorrente não encontrado");
  const paidAt = data.paid ? todayLocal() : null;
  // Liga o pagamento ao lançamento do banco, quando der para reconhecer pelo match_key:
  // é o que faz um aluguel pago por TED entrar no gasto do mês.
  let entryId: string | null = null;
  const key = (own.match_key as string | null)?.trim();
  if (data.paid && key) {
    const { start, end } = monthRange(data.month);
    const [hit] = await sql`
      SELECT id FROM fin_entries e
      WHERE e.user_id = ${userId} AND e.superseded = false AND e.amount < 0
        AND e.date BETWEEN ${start} AND ${end}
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
    DO UPDATE SET paid = EXCLUDED.paid, paid_at = EXCLUDED.paid_at,
      amount = COALESCE(EXCLUDED.amount, fin_recurring_payments.amount),
      entry_id = EXCLUDED.entry_id`;
  updateGoogle(sql, userId);
}

/** Valor e boleto de um mês, sem dizer que foi pago. null limpa e volta ao valor cadastrado. */
export async function setRecurringMonth(
  sql: Sql,
  userId: string,
  data: {
    recurring_id: string;
    month: string;
    amount: number | null;
    boleto_code: string | null;
  },
): Promise<void> {
  const [own] =
    await sql`SELECT id FROM fin_recurring WHERE id = ${data.recurring_id} AND user_id = ${userId}`;
  if (!own) throw new Error("Recorrente não encontrado");
  await sql`
    INSERT INTO fin_recurring_payments (user_id, recurring_id, month, paid, amount, boleto_code)
    VALUES (${userId}, ${data.recurring_id}, ${data.month}, NULL, ${data.amount}, ${data.boleto_code})
    ON CONFLICT (recurring_id, month)
    DO UPDATE SET amount = EXCLUDED.amount, boleto_code = EXCLUDED.boleto_code`;
  updateGoogle(sql, userId);
}
