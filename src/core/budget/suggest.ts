/** Tetos sugeridos a partir do que o dono costuma gastar. Função pura; só sugere, não grava. */
import { categoryOf, indexCategories } from "../ledger/categories";
import { personalExpenses } from "./filter";
import { planMonth } from "./forecast";
import { cents, round2, sum } from "./money";
import { addMonthsToMonth, monthOf } from "./time";
import type { BudgetData, Month } from "./types";

export interface CeilingSuggestion {
  category_id: string;
  slug: string;
  label: string;
  /** Gasto mediano nos últimos meses fechados. */
  typical: number;
  current: number | null;
  suggested: number;
}

export interface CeilingPlan {
  /** Meses fechados usados na conta (até 3, mais recente primeiro). */
  months: Month[];
  /** Gasto mediano do mês inteiro. */
  typicalTotal: number;
  limit: number;
  rows: CeilingSuggestion[];
  suggestedTotal: number;
  /** Gasto típico sem categoria: fica fora dos tetos até ser classificado. */
  unclassified: number;
}

/** Corte máximo sugerido no estilo de vida: acima disso a meta vira enfeite. */
const MAX_CUT = 0.3;
/** Categoria com menos que isto por mês não precisa de teto. */
const MIN_TYPICAL = 50;

function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}
const up10 = (v: number) => Math.ceil(v / 10) * 10;

export function suggestCeilings(data: BudgetData): CeilingPlan {
  const expenses = personalExpenses(data);
  const index = indexCategories(data.categories);
  const firstDate = expenses.reduce<string | null>(
    (m, x) => (!m || x.date < m ? x.date : m),
    null,
  );
  const current = monthOf(data.today);
  const months = [1, 2, 3]
    .map((n) => addMonthsToMonth(current, -n))
    // o primeiro mês do histórico pode ter começado no meio
    .filter(
      (m) => firstDate && (m > monthOf(firstDate) || firstDate === `${m}-01`),
    );
  const limit = data.settings.spending_limit;
  const empty = {
    months,
    typicalTotal: 0,
    limit,
    rows: [],
    suggestedTotal: 0,
    unclassified: 0,
  };
  if (!months.length) return empty;

  const perMonth = months.map((m) => {
    const plan = planMonth(data, m, expenses);
    const byCategory = new Map<string, number>();
    const add = (slug: string, v: number) =>
      byCategory.set(slug, (byCategory.get(slug) ?? 0) + cents(v));
    for (const x of plan.realized) add(x.category, x.amount);
    for (const p of plan.paidOutside) add(p.recurring.category, p.amount);
    return { total: cents(plan.spent), byCategory };
  });
  const typicalOf = (slug: string) =>
    median(perMonth.map((m) => m.byCategory.get(slug) ?? 0)) / 100;

  const unclassified = round2(typicalOf("outros"));
  const base = data.categories
    .filter(
      (c) =>
        c.active &&
        c.kind === "expense" &&
        c.counts_as_spending &&
        c.slug !== "outros",
    )
    .map((c) => ({
      category: categoryOf(c.slug, index),
      typical: round2(typicalOf(c.slug)),
    }))
    .filter((r) => r.typical >= MIN_TYPICAL);

  // Essenciais ficam no que já custam; o corte necessário sai do estilo de vida, até o máximo.
  const flexible = sum(
    base.filter((r) => r.category.group_key === "estilo_vida"),
    (r) => r.typical,
  );
  const excess = Math.max(
    0,
    sum(base, (r) => r.typical) + unclassified - limit,
  );
  const cut = flexible > 0 ? Math.min(MAX_CUT, excess / flexible) : 0;
  const rows = base
    .map(({ category: c, typical }) => ({
      category_id: c.id,
      slug: c.slug,
      label: c.label,
      typical,
      current: c.monthly_budget,
      suggested: up10(
        c.group_key === "estilo_vida" ? typical * (1 - cut) : typical,
      ),
    }))
    .sort((a, b) => b.typical - a.typical);

  return {
    months,
    typicalTotal: round2(median(perMonth.map((m) => m.total)) / 100),
    limit,
    rows,
    suggestedTotal: sum(rows, (r) => r.suggested),
    unclassified,
  };
}
