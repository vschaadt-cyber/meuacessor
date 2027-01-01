/** Dados de exemplo dos testes do orçamento. */
import { FALLBACK_CATEGORIES, type LedgerCategory } from "../ledger/categories";
import type {
  BudgetAccount,
  BudgetData,
  BudgetEntry,
  BudgetRecurring,
  Saving,
} from "./types";

export function categories(
  budgets: Record<string, number> = {},
): LedgerCategory[] {
  return FALLBACK_CATEGORIES.map((c) => ({
    ...c,
    counts_as_spending: c.slug !== "ajustes",
    monthly_budget: budgets[c.slug] ?? null,
  }));
}

export function account(p: Partial<BudgetAccount>): BudgetAccount {
  return {
    id: "bank",
    kind: "bank",
    name: "Sicoob",
    institution: null,
    number: null,
    default_entity: "pessoal",
    balance: 0,
    available_balance: null,
    swept_cash: null,
    credit_limit: null,
    available_limit: null,
    closing_day: null,
    due_day: null,
    origin: "pluggy",
    active: true,
    last_synced_at: null,
    in_personal_budget: true,
    ...p,
  };
}

let n = 0;
export function entry(p: Partial<BudgetEntry> = {}): BudgetEntry {
  n++;
  return {
    id: `e${n}`,
    account_id: "bank",
    date: "2026-08-10",
    purchase_date: null,
    description: "Compra",
    description_raw: null,
    amount: -100,
    flow: "expense",
    category: "mercado",
    entity: "pessoal",
    origin: "pluggy",
    reference_month: null,
    installment_number: null,
    total_installments: null,
    superseded: false,
    operation_type: null,
    ...p,
  };
}

export function recurring(p: Partial<BudgetRecurring> = {}): BudgetRecurring {
  n++;
  return {
    id: `r${n}`,
    description: "Internet Fibra",
    amount: 120,
    due_day: 25,
    category: "casa",
    entity: "pessoal",
    payment_method: "boleto",
    match_key: null,
    starts_on: "2026-01-01",
    ends_on: null,
    active: true,
    ...p,
  };
}

export function saving(p: Partial<Saving> = {}): Saving {
  n++;
  return {
    id: `s${n}`,
    date: "2026-08-06",
    amount: 1000,
    entry_id: null,
    origin: "manual",
    status: "confirmed",
    note: null,
    ...p,
  };
}

export function data(p: Partial<BudgetData> = {}): BudgetData {
  return {
    today: "2026-08-20",
    settings: {
      monthly_income: 12000,
      spending_limit: 8000,
      savings_goal: 4000,
      salary_account_id: null,
      salary_match: null,
      salary_min_amount: 3000,
      sync_enabled: true,
      sync_hour: 6,
    },
    accounts: [
      account({}),
      account({ id: "card", kind: "card", name: "Nubank" }),
      account({
        id: "porto",
        kind: "card",
        name: "Porto",
        in_personal_budget: false,
      }),
    ],
    entries: [],
    categories: categories(),
    recurring: [],
    recurringPayments: [],
    savings: [],
    ...p,
  };
}
