/** O que conta como gasto pessoal, em que data, e sem duplicatas arquivo x banco. */
import { categoryOf, indexCategories } from "../ledger/categories";
import { cents } from "./money";
import { addMonthsToDate, dayDiff, monthDiff, monthOf } from "./time";
import type {
  BudgetData,
  BudgetEntry,
  DedupeEntries,
  EffectiveDate,
  ISODate,
  IsPersonalExpense,
} from "./types";

export const SWEEP_OPS = new Set([
  "APLICACAO_APLIC_FINANCEIRA",
  "RENDIMENTO_APLIC_FINANCEIRA",
]);

/** Conta desconhecida conta como gasto: na dúvida, não subestimar. */
export const isPersonalExpense: IsPersonalExpense = (
  entry,
  account,
  category,
) =>
  entry.entity === "pessoal" &&
  account?.in_personal_budget !== false &&
  entry.flow === "expense" &&
  entry.amount < 0 &&
  category.counts_as_spending !== false &&
  !entry.superseded &&
  !SWEEP_OPS.has((entry.operation_type ?? "").toUpperCase());

export const effectiveDate: EffectiveDate = (entry) => {
  const n = entry.installment_number ?? 0;
  if (n <= 1) return entry.date;
  if (entry.purchase_date && entry.date === entry.purchase_date) {
    return addMonthsToDate(entry.purchase_date, n - 1);
  }
  // Fatura em PDF não traz purchase_date e imprime a data da compra em todas as parcelas:
  // data 2+ meses antes do vencimento só pode ser a da compra.
  if (
    entry.origin === "file" &&
    !entry.purchase_date &&
    entry.reference_month &&
    monthDiff(monthOf(entry.date), entry.reference_month) >= 2
  ) {
    return addMonthsToDate(entry.date, n - 1);
  }
  return entry.date;
};

function sameCharge(file: BudgetEntry, bank: BudgetEntry): boolean {
  if (
    file.account_id !== bank.account_id ||
    cents(file.amount) !== cents(bank.amount)
  )
    return false;
  // Parcelas diferentes da mesma compra têm o mesmo valor e a mesma data de compra.
  if (
    file.installment_number &&
    bank.installment_number &&
    file.installment_number !== bank.installment_number
  ) {
    return false;
  }
  const near = (a: ISODate, b: ISODate) => Math.abs(dayDiff(a, b)) <= 2;
  return (
    near(effectiveDate(file), effectiveDate(bank)) || near(file.date, bank.date)
  );
}

/** Tira o lançamento de arquivo que o banco já trouxe. Cada lançamento casa no máximo uma vez. */
export const dedupeEntries: DedupeEntries = (entries) => {
  const byDate = (a: BudgetEntry, b: BudgetEntry) =>
    effectiveDate(a).localeCompare(effectiveDate(b));
  const bank = entries
    .filter((e) => e.origin === "pluggy" && !e.superseded)
    .sort(byDate);
  const used = new Set<BudgetEntry>();
  const drop = new Set<BudgetEntry>();
  for (const file of entries
    .filter((e) => e.origin === "file" && !e.superseded)
    .sort(byDate)) {
    const match = bank.find((b) => !used.has(b) && sameCharge(file, b));
    if (match) {
      used.add(match);
      drop.add(file);
    }
  }
  return entries.filter((e) => !drop.has(e));
};

export interface Expense {
  entry: BudgetEntry;
  /** Data efetiva (parcela no mês certo). */
  date: ISODate;
  /** Sempre positivo. */
  amount: number;
  category: string;
}

/** Todos os gastos pessoais (passados e futuros), já sem duplicatas. */
export function personalExpenses(data: BudgetData): Expense[] {
  const accounts = new Map(data.accounts.map((a) => [a.id, a]));
  const index = indexCategories(data.categories);
  const out: Expense[] = [];
  for (const entry of dedupeEntries(data.entries)) {
    const category = categoryOf(entry.category, index);
    if (!isPersonalExpense(entry, accounts.get(entry.account_id), category))
      continue;
    out.push({
      entry,
      date: effectiveDate(entry),
      amount: Math.abs(entry.amount),
      category: category.slug,
    });
  }
  return out;
}
