/** Fechamento do mês: o que passou do teto, assinaturas e 3 cortes. Calculado na hora. */
import { categoryOf, indexCategories } from "../ledger/categories";
import { merchantKey } from "../ledger/classify";
import { personalExpenses, type Expense } from "./filter";
import {
  computeCategories,
  computeSummary,
  merchantOf,
  planMonth,
} from "./forecast";
import { cents, round2, sum } from "./money";
import { computeSavings } from "./savings";
import { addMonthsToMonth, dateInMonth, monthOf } from "./time";
import type {
  BudgetData,
  ComputeMonthClose,
  CutSuggestion,
  Month,
  OverBudget,
  Subscription,
} from "./types";

const SUBSCRIPTIONS = "assinaturas";
const RESTAURANTS = "restaurantes";

const brl = (v: number) => `R$ ${v.toFixed(2).replace(".", ",")}`;

function findSubscriptions(
  data: BudgetData,
  month: Month,
  expenses: Expense[],
): Subscription[] {
  const plan = planMonth(data, month, expenses);
  const single = (x: Expense) => (x.entry.total_installments ?? 0) <= 1;
  const found = new Map<string, Subscription>();
  const used = new Set<string>();
  const add = (key: string, sub: Subscription) => {
    const old = found.get(key);
    if (!old) found.set(key, sub);
    else {
      old.monthlyAmount = round2(old.monthlyAmount + sub.monthlyAmount);
      if (sub.lastDate && (!old.lastDate || sub.lastDate > old.lastDate))
        old.lastDate = sub.lastDate;
    }
  };

  // 1. categoria assinaturas
  for (const x of plan.realized) {
    if (x.category !== SUBSCRIPTIONS || !single(x)) continue;
    used.add(x.entry.id);
    const key = merchantOf(x.entry) || x.entry.id;
    add(key, {
      description: x.entry.description,
      monthlyAmount: x.amount,
      category: x.category,
      lastDate: x.date,
    });
  }

  // 2. recorrentes da categoria
  const first = `${month}-01`;
  const last = dateInMonth(month, 31);
  for (const r of data.recurring) {
    if (!r.active || r.entity !== "pessoal" || r.category !== SUBSCRIPTIONS)
      continue;
    if (r.starts_on > last || (r.ends_on && r.ends_on < first)) continue;
    const key = merchantKey(r.match_key || r.description);
    const full = merchantKey(r.description);
    const match = (r.match_key ?? "").trim().toLowerCase();
    const listed = [...found.entries()].some(
      ([k, s]) =>
        k === key ||
        k === full ||
        (match && s.description.toLowerCase().includes(match)),
    );
    if (listed) continue;
    const payment = data.recurringPayments.find(
      (p) => p.recurring_id === r.id && p.month === month,
    );
    add(full || r.id, {
      description: r.description,
      monthlyAmount: Math.abs(payment?.amount ?? r.amount),
      category: r.category,
      lastDate: null,
    });
  }

  // 3. mesma cobrança (estabelecimento e valor ±5%) uma vez em cada um dos 3 últimos meses
  for (const x of plan.realized) {
    const key = merchantOf(x.entry);
    if (!key || found.has(key) || used.has(x.entry.id) || !single(x)) continue;
    const repeats = [0, 1, 2].every((i) => {
      const m = addMonthsToMonth(month, -i);
      return (
        expenses.filter(
          (o) =>
            monthOf(o.date) === m &&
            o.date <= data.today &&
            single(o) &&
            merchantOf(o.entry) === key &&
            Math.abs(cents(o.amount) - cents(x.amount)) <=
              cents(x.amount) * 0.05,
        ).length === 1
      );
    });
    if (!repeats) continue;
    add(key, {
      description: x.entry.description,
      monthlyAmount: x.amount,
      category: x.category,
      lastDate: x.date,
    });
  }

  return [...found.values()].sort((a, b) => b.monthlyAmount - a.monthlyAmount);
}

export const computeMonthClose: ComputeMonthClose = (data, month) => {
  const summary = computeSummary(data, month);
  const categories = computeCategories(data, month);
  const savings = computeSavings(data, month);
  const expenses = personalExpenses(data);
  const subscriptions = findSubscriptions(data, month, expenses);

  const overBudget: OverBudget[] = [];
  const over = (label: string, budget: number, spent: number) => {
    if (cents(spent) > cents(budget))
      overBudget.push({ label, budget, spent, excess: round2(spent - budget) });
  };
  over("Total do mês", summary.limit, summary.spent);
  for (const c of categories)
    if (c.budget != null) over(c.label, c.budget, c.spent);

  const cuts: CutSuggestion[] = [];
  const restaurants = categories.find((c) => c.slug === RESTAURANTS);
  if (restaurants && restaurants.spent > 0) {
    const excess =
      restaurants.budget != null
        ? round2(restaurants.spent - restaurants.budget)
        : 0;
    cuts.push(
      excess > 0
        ? {
            title: "Voltar ao teto de restaurantes",
            detail: `Gasto de ${brl(restaurants.spent)}, ${brl(excess)} acima do teto.`,
            monthlySaving: excess,
          }
        : {
            title: "Reduzir restaurantes em 30%",
            detail: `Gasto de ${brl(restaurants.spent)} no mês.`,
            monthlySaving: round2(restaurants.spent * 0.3),
          },
    );
  }

  if (subscriptions.length > 0) {
    cuts.push({
      title: "Revisar assinaturas",
      detail: subscriptions
        .map((s) => `${s.description} (${brl(s.monthlyAmount)})`)
        .join(", "),
      monthlySaving: sum(subscriptions, (s) => s.monthlyAmount),
    });
  }

  // Média dos 3 meses anteriores (só os que têm algum gasto).
  const history = [1, 2, 3]
    .map((i) => planMonth(data, addMonthsToMonth(month, -i), expenses))
    .filter((p) => p.realized.length > 0 || p.paidOutside.length > 0);
  const index = indexCategories(data.categories);
  for (const c of categories) {
    if (c.slug === RESTAURANTS || c.slug === SUBSCRIPTIONS) continue;
    if (categoryOf(c.slug, index).group_key !== "estilo_vida") continue;
    const average = history.length
      ? (sum(
          history.flatMap((p) =>
            p.realized.filter((x) => x.category === c.slug),
          ),
          (x) => x.amount,
        ) +
          sum(
            history.flatMap((p) =>
              p.paidOutside.filter((x) => x.recurring.category === c.slug),
            ),
            (x) => x.amount,
          )) /
        history.length
      : null;
    const overCap = c.budget != null ? round2(c.spent - c.budget) : 0;
    const overAverage = average != null ? round2(c.spent - average) : 0;
    // o teto manda; sem estouro dele, vale o que passou da média
    const saving = overCap > 0 ? overCap : overAverage;
    if (saving <= 0) continue;
    cuts.push({
      title: `Cortar em ${c.label}`,
      detail:
        overCap > 0
          ? `Gasto de ${brl(c.spent)}, acima do teto de ${brl(c.budget!)}.`
          : `Gasto de ${brl(c.spent)}, acima da média de ${brl(round2(average!))}.`,
      monthlySaving: saving,
    });
  }

  return {
    month,
    closed: month < monthOf(data.today),
    limit: summary.limit,
    spent: summary.spent,
    goal: savings.goal,
    saved: savings.saved,
    overBudget,
    subscriptions,
    cuts: cuts.sort((a, b) => b.monthlySaving - a.monthlySaving).slice(0, 3),
  };
};
