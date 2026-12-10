/**
 * Visão de CONSUMO (não de caixa): quanto foi consumido no mês, pela data da compra.
 *
 * Regras:
 * - Só saídas reais de consumo: flow === "expense" e amount < 0.
 * - Contas bancárias E cartões contam (a compra no cartão é consumo do mês da compra).
 * - Pagamento de fatura, transferência e aplicação nunca contam.
 * - Lançamentos superseded nunca contam.
 * - Categorias com counts_as_spending = false (ex.: estornos e ajustes) não contam.
 * - Lançamentos com data futura ficam num balde separado ("previstos").
 */
import type { LedgerCategory } from "./categories";
import { GROUP_ORDER, categoryOf, indexCategories, type CategoryGroup } from "./categories";
import type { LedgerAccount, LedgerEntry } from "./types";

export type EntityFilter = "all" | string;

export interface SpendingCategory {
  slug: string;
  label: string;
  color: string;
  icon: string | null;
  group: CategoryGroup;
  budget: number | null;
  total: number;
  count: number;
  rows: LedgerEntry[];
}

export interface SpendingMerchant {
  name: string;
  total: number;
  count: number;
}

export interface SpendingTotals {
  total: number;
  rows: LedgerEntry[];
  byCategory: SpendingCategory[];
  byGroup: { group: CategoryGroup; total: number }[];
  byMerchant: SpendingMerchant[];
  upcoming: LedgerEntry[];
  upcomingTotal: number;
  reviewRows: LedgerEntry[];
}

export function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Mês de consumo: sempre a data da compra. */
export function spendingMonth(e: Pick<LedgerEntry, "date">): string {
  return e.date.slice(0, 7);
}

export function isSpendingEntry(
  e: LedgerEntry,
  accounts: Map<string, LedgerAccount>,
  index: Map<string, LedgerCategory>,
): boolean {
  if (e.superseded) return false;
  if (e.flow !== "expense") return false;
  if (e.amount >= 0) return false;
  const acc = accounts.get(e.account_id);
  if (acc && acc.kind !== "bank" && acc.kind !== "card") return false;
  const cat = categoryOf(e.category, index);
  return cat.counts_as_spending !== false;
}

export function computeSpending(
  entries: LedgerEntry[],
  accounts: LedgerAccount[],
  categories: LedgerCategory[],
  month: string,
  entity: EntityFilter = "all",
  today: string = todayISO(),
): SpendingTotals {
  const accMap = new Map(accounts.map((a) => [a.id, a]));
  const index = indexCategories(categories);

  const totals: SpendingTotals = {
    total: 0,
    rows: [],
    byCategory: [],
    byGroup: [],
    byMerchant: [],
    upcoming: [],
    upcomingTotal: 0,
    reviewRows: [],
  };

  const byCat = new Map<string, { total: number; rows: LedgerEntry[] }>();
  const byMerchant = new Map<string, { total: number; count: number }>();
  const byGroup = new Map<CategoryGroup, number>();

  for (const e of entries) {
    if (spendingMonth(e) !== month) continue;
    if (entity !== "all" && e.entity !== entity) continue;
    if (!isSpendingEntry(e, accMap, index)) continue;

    const value = Math.abs(e.amount);
    if (e.date > today) {
      totals.upcoming.push(e);
      totals.upcomingTotal += value;
      continue;
    }

    totals.total += value;
    totals.rows.push(e);
    if (e.status === "review") totals.reviewRows.push(e);

    const cat = categoryOf(e.category, index);
    const bucket = byCat.get(cat.slug) ?? { total: 0, rows: [] };
    bucket.total += value;
    bucket.rows.push(e);
    byCat.set(cat.slug, bucket);
    byGroup.set(cat.group_key, (byGroup.get(cat.group_key) ?? 0) + value);

    const name = (e.description || e.description_raw || "—").trim();
    const m = byMerchant.get(name) ?? { total: 0, count: 0 };
    m.total += value;
    m.count += 1;
    byMerchant.set(name, m);
  }

  totals.byCategory = [...byCat.entries()]
    .map(([slug, v]) => {
      const cat = categoryOf(slug, index);
      return {
        slug,
        label: cat.label,
        color: cat.color,
        icon: cat.icon,
        group: cat.group_key,
        budget: cat.monthly_budget,
        total: v.total,
        count: v.rows.length,
        rows: v.rows,
      };
    })
    .sort((a, b) => b.total - a.total);

  totals.byGroup = GROUP_ORDER.map((g) => ({ group: g, total: byGroup.get(g) ?? 0 }));

  totals.byMerchant = [...byMerchant.entries()]
    .map(([name, v]) => ({ name, total: v.total, count: v.count }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 10);

  return totals;
}

/** Série de consumo por mês (total e por grupo). */
export function spendingSeries(
  entries: LedgerEntry[],
  accounts: LedgerAccount[],
  categories: LedgerCategory[],
  months: string[],
  entity: EntityFilter = "all",
  today: string = todayISO(),
) {
  return months.map((m) => {
    const t = computeSpending(entries, accounts, categories, m, entity, today);
    const groups = Object.fromEntries(t.byGroup.map((g) => [g.group, g.total])) as Record<CategoryGroup, number>;
    return { month: m, total: t.total, ...groups };
  });
}

/** Média dos N meses anteriores ao mês informado. */
export function previousMonths(month: string, count: number): string[] {
  const [y, m] = month.split("-").map(Number);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(y, (m ?? 1) - 1 - (count - i), 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });
}

export function averageSpending(
  entries: LedgerEntry[],
  accounts: LedgerAccount[],
  categories: LedgerCategory[],
  months: string[],
  entity: EntityFilter = "all",
  today: string = todayISO(),
): { total: number; byCategory: Map<string, number> } {
  const byCategory = new Map<string, number>();
  let total = 0;
  for (const m of months) {
    const t = computeSpending(entries, accounts, categories, m, entity, today);
    total += t.total;
    for (const c of t.byCategory) byCategory.set(c.slug, (byCategory.get(c.slug) ?? 0) + c.total);
  }
  const n = Math.max(1, months.length);
  for (const [k, v] of byCategory) byCategory.set(k, v / n);
  return { total: total / n, byCategory };
}
