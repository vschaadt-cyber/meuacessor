/** Carrega o que cashOutlook precisa e mantém o aviso de falta de dinheiro. */
import { todayLocal } from "@/core/budget/time";
import { addDays, cardSummaries, upcomingItems } from "@/core/ledger/home";
import {
  cashOutlook,
  OUTLOOK_DAYS,
  type CashOutlook,
} from "@/core/ledger/outlook";
import type {
  LedgerAccount,
  LedgerBill,
  LedgerEntry,
} from "@/core/ledger/types";
import { fmtBRL } from "@/core/format";
import { loadMonthBills } from "./bills.server";
import type { Sql } from "./db.server";

/** O aviso aparece quando o aperto começa em até estes dias. */
const NOTICE_DAYS = 10;
/** Conta não paga continua na previsão por estes dias depois de vencer. */
const LATE_DAYS = 7;

export async function loadCashOutlook(
  sql: Sql,
  userId: string,
): Promise<CashOutlook> {
  const today = todayLocal();
  const until = addDays(today, OUTLOOK_DAYS);
  const lateFrom = addDays(today, -LATE_DAYS);
  const months: string[] = [];
  for (let d = lateFrom; d <= until; d = addDays(d, 1))
    if (months.at(-1) !== d.slice(0, 7)) months.push(d.slice(0, 7));
  const [accounts, entries, bills, ...monthBills] = await Promise.all([
    sql<LedgerAccount[]>`SELECT * FROM fin_accounts WHERE user_id = ${userId}`,
    // Mais de 3 meses: o costume de entradas e as parcelas da fatura anterior.
    sql`
      SELECT e.id, e.account_id, e.bill_id, e.date, e.description, e.description_raw, e.amount, e.flow,
             e.category, e.entity, e.status, e.origin, e.reference_month, e.installment_number,
             e.total_installments, e.superseded, left(p.bill_forecast, 7) AS bill_forecast
      FROM fin_entries e
      LEFT JOIN pluggy_transactions p
        ON e.origin = 'pluggy' AND p.id = e.external_id AND p.user_id = e.user_id
      WHERE e.user_id = ${userId} AND e.superseded = false AND e.date >= ${addDays(today, -125)}`,
    sql<
      LedgerBill[]
    >`SELECT * FROM fin_bills WHERE user_id = ${userId} AND superseded = false`,
    ...months.map((m) => loadMonthBills(sql, userId, m)),
  ]);
  const acc = [...accounts] as LedgerAccount[];
  const ent = entries.map((e) => ({
    ...e,
    raw: null,
  })) as unknown as LedgerEntry[];
  // O banco só confirma o pagamento na fatura seguinte; o débito na conta já mostra que foi paga.
  const payments = ent.filter((e) => e.flow === "card_payment" && e.amount < 0);
  const settled = [...bills].map((b) => {
    const from = b.closing_date ?? (b.due_date && addDays(b.due_date, -15));
    const debit =
      from &&
      payments.find(
        (e) =>
          e.date >= from &&
          e.date <= today &&
          Math.round(-e.amount * 100) === Math.round(Math.abs(b.total) * 100),
      );
    return debit ? { ...b, paid: true } : b;
  });
  const paidIds = new Set(settled.filter((b) => b.paid).map((b) => b.id));
  // Conta fixa no cartão sai pela fatura, não pelo saldo.
  const due = monthBills
    .flat()
    .filter((b) => b.payment_method !== "cartao" && !paidIds.has(b.ref_id));
  const cards = cardSummaries(acc, settled, ent, today);
  const upcoming = upcomingItems(due, ent, acc, cards, today, until, "pessoal");
  // Venceu há pouco e ninguém pagou: o dinheiro ainda vai sair.
  for (const b of due) {
    if (b.paid || b.entity !== "pessoal" || !b.due_date) continue;
    if (b.due_date < lateFrom || b.due_date >= today) continue;
    upcoming.push({
      date: today,
      description: `${b.description} (venceu ${dayMonth(b.due_date)})`,
      amount: -Math.abs(b.amount),
      kind: b.kind,
      refId: b.ref_id,
    });
  }
  return cashOutlook(acc, ent, upcoming, today);
}

const dayMonth = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Um aviso aberto por aperto; some quando o dinheiro entra ou a conta é paga. */
export async function storeCashNotice(sql: Sql, userId: string): Promise<void> {
  const o = await loadCashOutlook(sql, userId);
  const gap =
    o.gap && o.gap.startsOn <= addDays(o.today, NOTICE_DAYS) ? o.gap : null;
  const key = gap ? `cash:${gap.startsOn}` : "";
  await sql`
    UPDATE fin_notices SET resolved_at = now()
    WHERE user_id = ${userId} AND kind = 'cash_gap' AND resolved_at IS NULL AND dedupe_key <> ${key}`;
  if (!gap) return;
  const title = `Faltam ${fmtBRL(gap.missing)} até ${dayMonth(gap.by)}`;
  const body = `Vencem ${fmtBRL(gap.due)} e há ${fmtBRL(o.cash)} nas contas.`;
  const data = {
    date: gap.startsOn,
    by: gap.by,
    missing: gap.missing,
    due: gap.due,
    cash: o.cash,
  };
  // Dispensado continua dispensado; resolvido reabre, porque o mesmo aperto voltou.
  await sql`
    INSERT INTO fin_notices (user_id, kind, dedupe_key, title, body, data)
    VALUES (${userId}, 'cash_gap', ${key}, ${title}, ${body}, ${sql.json(data)})
    ON CONFLICT (user_id, dedupe_key) DO UPDATE
      SET title = EXCLUDED.title, body = EXCLUDED.body, data = EXCLUDED.data, resolved_at = NULL
      WHERE fin_notices.dismissed_at IS NULL`;
}
