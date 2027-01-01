/** Realizado, compromissos, previsão e tetos do mês. */
import { categoryOf, indexCategories } from "../ledger/categories";
import { merchantKey } from "../ledger/classify";
import {
  effectiveDate,
  personalExpenses,
  SWEEP_OPS,
  type Expense,
} from "./filter";
import { cents, normalizeText, round2, sum } from "./money";
import {
  addMonthsToDate,
  addMonthsToMonth,
  dateInMonth,
  dayDiff,
  dayOf,
  daysInMonth,
  monthDiff,
  monthOf,
} from "./time";
import type {
  AlertLevel,
  BudgetData,
  BudgetEntry,
  BudgetRecurring,
  CategoryBudget,
  Commitment,
  ComputeCategories,
  ComputeCommitments,
  ComputeSummary,
  Month,
} from "./types";

const HIGHLIGHT_SLUG = "restaurantes";

export function merchantOf(
  entry: Pick<BudgetEntry, "description" | "description_raw">,
): string {
  return merchantKey(entry.description_raw || entry.description || "");
}

export function usage(
  spent: number,
  limit: number,
): { usedPct: number; level: AlertLevel | null } {
  if (cents(limit) <= 0) {
    return cents(spent) > 0
      ? { usedPct: 100, level: 100 }
      : { usedPct: 0, level: null };
  }
  const level =
    ([100, 90, 70] as const).find(
      (l) => cents(spent) * 100 >= cents(limit) * l,
    ) ?? null;
  return { usedPct: (cents(spent) / cents(limit)) * 100, level };
}

// ---------------------------------------------------------------------------
// Parcelas

/**
 * Agrupa as parcelas conhecidas em compras. Mesma conta, estabelecimento, total e valor (±R$1);
 * duas compras iguais são separadas pelo mês de origem e por números repetidos.
 */
function installmentSeries(expenses: Expense[], data: BudgetData): Expense[][] {
  // Inclui parcelas de qualquer entidade: a última classificação conhecida manda na série.
  const personal = new Map(expenses.map((x) => [x.entry.id, x]));
  const all: Expense[] = data.entries
    .filter(
      (e) =>
        !e.superseded &&
        e.amount < 0 &&
        (e.total_installments ?? 0) > 1 &&
        e.installment_number,
    )
    .flatMap((e) => {
      const own = personal.get(e.id);
      if (own) return [own];
      if (e.entity === "pessoal" && e.flow === "expense") return []; // duplicata ou fora do orçamento
      return [
        {
          entry: e,
          date: effectiveDate(e),
          amount: -e.amount,
          category: e.category,
        },
      ];
    });

  const origin = (x: Expense) =>
    addMonthsToMonth(monthOf(x.date), 1 - x.entry.installment_number!);
  all.sort(
    (a, b) =>
      origin(a).localeCompare(origin(b)) ||
      a.entry.installment_number! - b.entry.installment_number!,
  );

  const series: Expense[][] = [];
  for (const x of all) {
    const candidates = series
      .filter((s) => {
        const head = s[0];
        return (
          head.entry.account_id === x.entry.account_id &&
          head.entry.total_installments === x.entry.total_installments &&
          merchantOf(head.entry) === merchantOf(x.entry) &&
          Math.abs(cents(head.amount) - cents(x.amount)) <= 100 &&
          Math.abs(monthDiff(origin(head), origin(x))) <= 1 &&
          !s.some(
            (y) => y.entry.installment_number === x.entry.installment_number,
          )
        );
      })
      .sort(
        (a, b) =>
          Math.abs(monthDiff(origin(a[0]), origin(x))) -
          Math.abs(monthDiff(origin(b[0]), origin(x))),
      );
    if (candidates[0]) candidates[0].push(x);
    else series.push([x]);
  }
  return series;
}

function installmentCommitments(
  data: BudgetData,
  month: Month,
  expenses: Expense[],
): Commitment[] {
  const personalIds = new Set(expenses.map((x) => x.entry.id));
  const out: Commitment[] = [];
  for (const series of installmentSeries(expenses, data)) {
    const base = series.reduce((a, b) =>
      b.entry.installment_number! > a.entry.installment_number! ? b : a,
    );
    if (!personalIds.has(base.entry.id)) continue;
    const n = base.entry.installment_number!;
    for (let k = n + 1; k <= base.entry.total_installments!; k++) {
      const date = addMonthsToDate(base.date, k - n);
      if (monthOf(date) !== month) continue;
      out.push({
        kind: "installment",
        date,
        description: `${base.entry.description} (${k}/${base.entry.total_installments})`,
        category: base.category,
        amount: base.amount,
        ref_id: base.entry.id,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Recorrentes

interface Candidate {
  /** id do lançamento; vazio nas parcelas projetadas. */
  entryId: string | null;
  text: string;
  merchant: string;
  amount: number;
}

/** Recorrente pago sem gasto lançado: em dinheiro, ou ligado a uma transferência. */
export interface PaidOutside {
  recurring: BudgetRecurring;
  date: string;
  amount: number;
  /** Conta do lançamento; null = dinheiro. */
  accountId: string | null;
}

/** Pagamento de fatura de cartão: as compras já contam, o pagamento nunca. */
function isCardBillPayment(e: BudgetEntry, data: BudgetData): boolean {
  if ((e.operation_type ?? "").toUpperCase() === "PAGAMENTO_FATURA")
    return true;
  const text = normalizeText(`${e.description} ${e.description_raw ?? ""}`);
  if (
    /CARTAO|CARTOES|FATURA|\bCART\b|\bCARD\b|INTERCREDIS|NUBANK|NU PAGAMENTOS/.test(
      text,
    )
  )
    return true;
  // O crédito do pagamento aparece num cartão conectado.
  const cards = new Set(
    data.accounts.filter((a) => a.kind === "card").map((a) => a.id),
  );
  return data.entries.some(
    (o) =>
      cards.has(o.account_id) &&
      o.flow === "card_payment" &&
      cents(Math.abs(o.amount)) === cents(Math.abs(e.amount)) &&
      Math.abs(dayDiff(e.date, o.date)) <= 5,
  );
}

/**
 * Saída bancária que não é "gasto" pelo tipo (TED, boleto lido como pagamento), mas que paga um
 * recorrente pessoal e por isso conta.
 */
function isBankPayment(e: BudgetEntry, data: BudgetData): boolean {
  const account = data.accounts.find((a) => a.id === e.account_id);
  if (account?.kind === "card" || account?.in_personal_budget === false)
    return false;
  if (e.superseded || e.amount >= 0 || e.entity !== "pessoal") return false;
  if (SWEEP_OPS.has((e.operation_type ?? "").toUpperCase())) return false;
  return (
    e.flow === "transfer" ||
    (e.flow === "card_payment" && !isCardBillPayment(e, data))
  );
}

/**
 * Transferências ligadas à mão a um recorrente pago (ex.: aluguel por TED). Cada lançamento
 * conta uma vez só, no primeiro mês (e recorrente) que o liga.
 */
function linkedTransfers(
  data: BudgetData,
  month: Month,
  active: BudgetRecurring[],
): PaidOutside[] {
  const recurring = new Map(
    data.recurring.filter((r) => r.entity === "pessoal").map((r) => [r.id, r]),
  );
  const entries = new Map(data.entries.map((e) => [e.id, e]));
  const seen = new Set<string>();
  const out: PaidOutside[] = [];
  const links = data.recurringPayments
    .filter((p) => p.paid && p.entry_id && recurring.has(p.recurring_id))
    .sort(
      (a, b) =>
        a.month.localeCompare(b.month) ||
        a.recurring_id.localeCompare(b.recurring_id),
    );
  for (const p of links) {
    const e = entries.get(p.entry_id!);
    if (!e || seen.has(e.id)) continue;
    seen.add(e.id);
    if (p.month !== month || !active.some((r) => r.id === p.recurring_id))
      continue;
    if (!isBankPayment(e, data)) continue;
    out.push({
      recurring: recurring.get(p.recurring_id)!,
      date: e.date,
      amount: -e.amount,
      accountId: e.account_id,
    });
  }
  return out;
}

export interface MonthPlan {
  month: Month;
  /** Gastos com data efetiva no mês, até hoje. */
  realized: Expense[];
  /** Recorrentes que entram no realizado sem um gasto lançado. */
  paidOutside: PaidOutside[];
  commitments: Commitment[];
  /** Lançamentos do mês que são de um recorrente (fora do gasto variável). */
  recurringEntryIds: Set<string>;
  spent: number;
}

export function planMonth(
  data: BudgetData,
  month: Month,
  expenses = personalExpenses(data),
): MonthPlan {
  const current = monthOf(data.today);
  const inMonth = expenses.filter((x) => monthOf(x.date) === month);
  const realized = inMonth.filter((x) => x.date <= data.today);
  const scheduled: Commitment[] = inMonth
    .filter((x) => x.date > data.today)
    .map((x) => ({
      kind: "scheduled",
      date: x.date,
      description: x.entry.description,
      category: x.category,
      amount: x.amount,
      ref_id: x.entry.id,
    }));
  const installments =
    month >= current ? installmentCommitments(data, month, expenses) : [];

  const candidates: Candidate[] = [
    ...inMonth.map((x) => ({
      entryId: x.entry.id,
      text: `${x.entry.description}\n${x.entry.description_raw ?? ""}`.toLowerCase(),
      merchant: merchantOf(x.entry),
      amount: x.amount,
    })),
    ...installments.map((c) => ({
      entryId: null,
      text: c.description.toLowerCase(),
      merchant: merchantKey(c.description),
      amount: c.amount,
    })),
  ];

  const payments = new Map(
    data.recurringPayments
      .filter((p) => p.month === month)
      .map((p) => [p.recurring_id, p]),
  );
  const active: BudgetRecurring[] = [];
  const first = `${month}-01`;
  const last = dateInMonth(month, 31);
  for (const r of data.recurring) {
    if (r.entity !== "pessoal") continue;
    const inRange =
      r.active && r.starts_on <= last && (!r.ends_on || r.ends_on >= first);
    // Dinheiro já gasto continua valendo mesmo se o recorrente foi desativado depois.
    if (inRange || payments.get(r.id)?.paid) active.push(r);
  }
  active.sort((a, b) => a.due_day - b.due_day || a.id.localeCompare(b.id));

  // Lançamentos ligados à mão (a qualquer mês) não servem para o casamento automático.
  const linked = new Set(
    data.recurringPayments
      .map((p) => p.entry_id)
      .filter((id): id is string => !!id),
  );
  const taken = new Set<Candidate>();
  const matched = new Set<string>();
  const recurringEntryIds = new Set<string>();
  for (const r of active) {
    const entryId = payments.get(r.id)?.entry_id;
    if (!entryId) continue;
    matched.add(r.id);
    recurringEntryIds.add(entryId);
  }
  const amountOf = (r: BudgetRecurring) =>
    Math.abs(payments.get(r.id)?.amount ?? r.amount);
  const autoMatch = (r: BudgetRecurring, fits: (c: Candidate) => boolean) => {
    if (matched.has(r.id)) return;
    const best = candidates
      .filter(
        (c) =>
          !taken.has(c) && !(c.entryId && linked.has(c.entryId)) && fits(c),
      )
      .sort(
        (a, b) =>
          Math.abs(a.amount - amountOf(r)) - Math.abs(b.amount - amountOf(r)),
      )[0];
    if (!best) return;
    taken.add(best);
    matched.add(r.id);
    if (best.entryId) recurringEntryIds.add(best.entryId);
  };
  const key = (r: BudgetRecurring) => (r.match_key ?? "").trim().toLowerCase();
  for (const r of active)
    if (key(r)) autoMatch(r, (c) => c.text.includes(key(r)));
  for (const r of active) {
    const merchant = merchantKey(r.description);
    if (key(r) || !merchant) continue;
    autoMatch(
      r,
      (c) =>
        c.merchant === merchant &&
        Math.abs(cents(c.amount) - cents(amountOf(r))) <=
          cents(amountOf(r)) * 0.15,
    );
  }

  const paidOutside = linkedTransfers(data, month, active);
  // TED/boleto que paga um recorrente com match_key, sem ninguém ter marcado nada.
  // Inclui desativados: o dinheiro já saiu. paid=false marcado à mão é respeitado.
  const transfers = data.entries.filter(
    (e) =>
      monthOf(e.date) === month &&
      e.date <= data.today &&
      !linked.has(e.id) &&
      isBankPayment(e, data),
  );
  const used = new Set<string>();
  const byKey = data.recurring
    .filter(
      (r) =>
        r.entity === "pessoal" &&
        key(r) &&
        !matched.has(r.id) &&
        payments.get(r.id)?.paid !== false,
    )
    .filter((r) => r.starts_on <= last && (!r.ends_on || r.ends_on >= first))
    .sort(
      (a, b) =>
        Number(b.active) - Number(a.active) ||
        a.due_day - b.due_day ||
        a.id.localeCompare(b.id),
    );
  for (const r of byKey) {
    const distance = (e: BudgetEntry) =>
      Math.abs(Math.abs(e.amount) - amountOf(r));
    const best = transfers
      .filter(
        (e) =>
          !used.has(e.id) &&
          `${e.description}\n${e.description_raw ?? ""}`
            .toLowerCase()
            .includes(key(r)),
      )
      .sort(
        (a, b) => distance(a) - distance(b) || a.date.localeCompare(b.date),
      )[0];
    if (!best) continue;
    used.add(best.id);
    matched.add(r.id);
    paidOutside.push({
      recurring: r,
      date: best.date,
      amount: -best.amount,
      accountId: best.account_id,
    });
  }
  const recurring: Commitment[] = [];
  for (const r of active) {
    if (matched.has(r.id)) continue;
    const date = dateInMonth(month, r.due_day);
    const amount = amountOf(r);
    const paid = payments.get(r.id)?.paid;
    if (paid && r.payment_method === "dinheiro") {
      paidOutside.push({ recurring: r, date, amount, accountId: null });
      continue;
    }
    // Pago pelo banco mas o lançamento ainda não chegou: segue como compromisso até chegar.
    if (month < current && !paid) continue;
    recurring.push({
      kind: "recurring",
      date,
      description: r.description,
      category: r.category,
      amount,
      ref_id: r.id,
    });
  }

  const index = indexCategories(data.categories);
  const commitments = [...scheduled, ...installments, ...recurring]
    .filter((c) => categoryOf(c.category, index).counts_as_spending !== false)
    .map((c) => ({ ...c, category: categoryOf(c.category, index).slug }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    month,
    realized,
    paidOutside: paidOutside.map((p) => ({
      ...p,
      recurring: {
        ...p.recurring,
        category: categoryOf(p.recurring.category, index).slug,
      },
    })),
    commitments,
    recurringEntryIds,
    spent: round2(
      sum(realized, (x) => x.amount) + sum(paidOutside, (p) => p.amount),
    ),
  };
}

export const computeCommitments: ComputeCommitments = (data, month) =>
  planMonth(data, month).commitments;

// ---------------------------------------------------------------------------
// Resumo

/** Ritmo do mês é medido sobre pelo menos estes dias: o começo do mês não vira tendência. */
const MIN_RATE_DAYS = 7;
/** Compra avulsa acima desta fração do limite conta no realizado, mas não no ritmo do mês. */
const ONE_OFF_SHARE = 0.1;

/** Gasto variável: nem parcela nem recorrente. `maxAmount` deixa de fora as compras grandes. */
const variableSpent = (plan: MonthPlan, maxAmount = Infinity) =>
  sum(
    plan.realized.filter(
      (x) =>
        (x.entry.total_installments ?? 0) <= 1 &&
        !plan.recurringEntryIds.has(x.entry.id) &&
        x.amount <= maxAmount,
    ),
    (x) => x.amount,
  );

/** Média diária de gasto variável nos 3 meses anteriores ao corrente; null sem histórico. */
function historicalDailyRate(
  data: BudgetData,
  expenses: Expense[],
): number | null {
  const current = monthOf(data.today);
  const firstDate = expenses.reduce<string | null>(
    (min, x) => (!min || x.date < min ? x.date : min),
    null,
  );
  if (!firstDate) return null;
  let total = 0;
  let days = 0;
  for (let i = 1; i <= 3; i++) {
    const month = addMonthsToMonth(current, -i);
    if (month < monthOf(firstDate)) continue;
    total += variableSpent(planMonth(data, month, expenses));
    // Primeiro mês com dados pode começar no meio: não diluir a média.
    days +=
      month === monthOf(firstDate)
        ? dayDiff(firstDate, dateInMonth(month, 31)) + 1
        : daysInMonth(month);
  }
  return days > 0 ? total / days : null;
}

export const computeSummary: ComputeSummary = (data, month) => {
  const expenses = personalExpenses(data);
  const plan = planMonth(data, month, expenses);
  const current = monthOf(data.today);
  const dim = daysInMonth(month);
  const limit = data.settings.spending_limit;
  const committed = sum(plan.commitments, (c) => c.amount);
  const available = round2(limit - plan.spent - committed);
  const daysLeft =
    month < current ? 0 : month > current ? dim : dim - dayOf(data.today) + 1;

  let forecast = plan.spent;
  if (month >= current) {
    const history = historicalDailyRate(data, expenses);
    const elapsed = month === current ? dayOf(data.today) : 0;
    const oneOff = limit > 0 ? limit * ONE_OFF_SHARE : Infinity;
    const now = elapsed
      ? variableSpent(plan, oneOff) / Math.max(elapsed, MIN_RATE_DAYS)
      : 0;
    const p = elapsed / dim;
    const rate = history === null ? now : p * now + (1 - p) * history;
    forecast = round2(plan.spent + committed + rate * (dim - elapsed));
  }

  return {
    month,
    today: data.today,
    limit,
    spent: plan.spent,
    ...usage(plan.spent, limit),
    committed,
    commitments: plan.commitments,
    available,
    daysLeft,
    perDay:
      daysLeft > 0
        ? Math.floor(Math.max(0, cents(available)) / daysLeft) / 100
        : 0,
    forecast,
    forecastOverLimit: round2(Math.max(0, forecast - limit)),
  };
};

// ---------------------------------------------------------------------------
// Categorias

export const computeCategories: ComputeCategories = (data, month) => {
  const plan = planMonth(data, month);
  const spent = new Map<string, number>();
  const committed = new Map<string, number>();
  const add = (map: Map<string, number>, slug: string, v: number) =>
    map.set(slug, (map.get(slug) ?? 0) + cents(v));
  for (const x of plan.realized) add(spent, x.category, x.amount);
  for (const p of plan.paidOutside) add(spent, p.recurring.category, p.amount);
  for (const c of plan.commitments) add(committed, c.category, c.amount);

  const index = indexCategories(data.categories);
  const slugs = new Set([
    ...data.categories
      .filter(
        (c) =>
          c.active &&
          c.counts_as_spending &&
          c.kind === "expense" &&
          c.monthly_budget != null,
      )
      .map((c) => c.slug),
    ...spent.keys(),
    ...committed.keys(),
  ]);

  const rows: CategoryBudget[] = [...slugs]
    .filter((slug) => categoryOf(slug, index).counts_as_spending !== false)
    .map((slug) => {
      const cat = categoryOf(slug, index);
      const value = (spent.get(cat.slug) ?? 0) / 100;
      const use =
        cat.monthly_budget == null ? null : usage(value, cat.monthly_budget);
      return {
        category_id: cat.id,
        slug: cat.slug,
        label: cat.label,
        color: cat.color,
        icon: cat.icon,
        budget: cat.monthly_budget,
        spent: value,
        committed: (committed.get(cat.slug) ?? 0) / 100,
        usedPct: use?.usedPct ?? null,
        level: use?.level ?? null,
        highlight: cat.slug === HIGHLIGHT_SLUG,
      };
    });

  return rows.sort(
    (a, b) =>
      Number(b.highlight) - Number(a.highlight) ||
      (b.usedPct ?? -1) - (a.usedPct ?? -1) ||
      b.spent - a.spent ||
      a.label.localeCompare(b.label, "pt-BR"),
  );
};
