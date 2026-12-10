/**
 * Visão por CAIXA: o mês responde "o que realmente entrou e saiu das contas bancárias".
 *
 * Regras (funções puras, testadas em cash.test.ts):
 * - Só lançamentos de contas bancárias (kind === "bank") movimentam caixa.
 * - Compras no cartão (kind === "card") NUNCA entram em saídas de caixa: são dívida,
 *   detalhada na fatura.
 * - O pagamento da fatura entra uma única vez, na data do débito bancário.
 * - O espelho do pagamento no cartão (crédito positivo) é ignorado.
 * - Transferências entre contas e aplicações/resgates ficam em baldes separados.
 */
import { billMonth } from "./bill-reconcile";
import type { LedgerAccount, LedgerBill, LedgerEntry } from "./types";

export { billMonth };

export type CashBucket = "income" | "expense" | "transfer" | "investment" | "card" | "ignored";

export interface CashTotals {
  income: number;
  expense: number;
  net: number;
  incomeRows: LedgerEntry[];
  expenseRows: LedgerEntry[];
  transferRows: LedgerEntry[];
  investmentRows: LedgerEntry[];
  cardRows: LedgerEntry[];
  reviewRows: LedgerEntry[];
  byEntity: Record<string, number>;
  byCategory: { id: string; total: number }[];
}

/** Nome de apresentação da instituição (não altera o dado gravado). */
export function displayAccountName(name: string | null | undefined): string {
  const raw = (name ?? "").trim();
  if (!raw) return "Conta";
  const n = raw.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  if (/sicoob|gigatec|gigate/.test(n)) return normalizeSuffix(raw, "Sicoob");
  if (/nubank|nu pagamentos/.test(n)) return normalizeSuffix(raw, "Nubank");
  if (/porto/.test(n)) return normalizeSuffix(raw, "Porto");
  if (/bradesco/.test(n)) return normalizeSuffix(raw, "Bradesco");
  return raw;
}

/** Mantém marcações úteis do nome original, como "(arquivo)". */
function normalizeSuffix(raw: string, brand: string): string {
  const extra = raw.match(/\((arquivo|antigo)\)/i);
  return extra ? `${brand} (${extra[1].toLowerCase()})` : brand;
}

export function monthOfEntry(e: Pick<LedgerEntry, "date" | "reference_month">): string {
  return e.reference_month ?? e.date.slice(0, 7);
}

/** Mês de caixa: sempre a data efetiva do lançamento bancário. */
export function cashMonth(e: Pick<LedgerEntry, "date" | "reference_month">, kind: "bank" | "card"): string {
  return kind === "bank" ? e.date.slice(0, 7) : monthOfEntry(e);
}

export function bucketOf(e: LedgerEntry, kind: "bank" | "card"): CashBucket {
  if (kind === "card") return "card";
  switch (e.flow) {
    case "transfer":
      return "transfer";
    case "investment":
      return "investment";
    case "card_payment":
      // Saída real de caixa quando o dinheiro deixa a conta; crédito espelho é ignorado.
      return e.amount < 0 ? "expense" : "ignored";
    case "income":
      return e.amount >= 0 ? "income" : "expense";
    default:
      return e.amount >= 0 ? "income" : "expense";
  }
}

export function computeCash(
  entries: LedgerEntry[],
  accounts: LedgerAccount[],
  month: string,
): CashTotals {
  const kindById = new Map(accounts.map((a) => [a.id, a.kind]));
  const totals: CashTotals = {
    income: 0,
    expense: 0,
    net: 0,
    incomeRows: [],
    expenseRows: [],
    transferRows: [],
    investmentRows: [],
    cardRows: [],
    reviewRows: [],
    byEntity: {},
    byCategory: [],
  };
  const cat = new Map<string, number>();

  for (const e of entries) {
    if (e.superseded) continue;
    const kind = kindById.get(e.account_id) ?? "bank";
    if (cashMonth(e, kind) !== month) continue;
    const bucket = bucketOf(e, kind);
    if (bucket === "income") {
      totals.income += Math.abs(e.amount);
      totals.incomeRows.push(e);
    } else if (bucket === "expense") {
      const v = Math.abs(e.amount);
      totals.expense += v;
      totals.expenseRows.push(e);
      totals.byEntity[e.entity] = (totals.byEntity[e.entity] ?? 0) + v;
      cat.set(e.category, (cat.get(e.category) ?? 0) + v);
    } else if (bucket === "transfer") {
      totals.transferRows.push(e);
    } else if (bucket === "investment") {
      totals.investmentRows.push(e);
    } else if (bucket === "card") {
      totals.cardRows.push(e);
    }
    if (e.status === "review" && bucket !== "ignored") totals.reviewRows.push(e);
  }

  totals.net = totals.income - totals.expense;
  totals.byCategory = [...cat.entries()]
    .map(([id, total]) => ({ id, total }))
    .sort((a, b) => b.total - a.total);
  return totals;
}

/** Série mês a mês de caixa (entradas, saídas, saldo). */
export function cashSeries(
  entries: LedgerEntry[],
  accounts: LedgerAccount[],
  months: string[],
): { month: string; income: number; expense: number; net: number }[] {
  return months.map((m) => {
    const t = computeCash(entries, accounts, m);
    return { month: m, income: t.income, expense: t.expense, net: t.net };
  });
}

/** Faturas válidas que vencem exatamente no mês informado. */
export function billsOfMonth(bills: LedgerBill[], month: string): LedgerBill[] {
  return bills
    .filter((b) => !b.superseded && b.total > 0 && billMonth(b) === month)
    .sort((a, b) => (a.due_date ?? "").localeCompare(b.due_date ?? ""));
}

/** Faturas do mês ainda em aberto (o que ainda vai sair do caixa naquele mês). */
export function openBillsOfMonth(bills: LedgerBill[], month: string): LedgerBill[] {
  return billsOfMonth(bills, month).filter((b) => !b.paid);
}

export function sumBills(bills: LedgerBill[]): number {
  return bills.reduce((s, b) => s + b.total, 0);
}

/** Faturas de cartão por mês de vencimento (dívida, nunca caixa). */
export function billsByMonth(bills: LedgerBill[], months: string[]) {
  return months.map((m) => {
    const rows = billsOfMonth(bills, m);
    return {
      month: m,
      total: sumBills(rows),
      paid: sumBills(rows.filter((b) => b.paid)),
      open: sumBills(rows.filter((b) => !b.paid)),
      rows,
    };
  });
}
