import { useCallback, useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getLedger, updateEntry, saveRule, deleteRule, applyRules, updateAccount } from "@/functions/ledger.functions";
import { classifyEntry } from "@/functions/ai.functions";
import type { EntityId, LedgerAccount, LedgerEntry, LedgerSnapshot } from "@/core/ledger/types";

export const emptySnapshot: LedgerSnapshot = {
  accounts: [],
  entries: [],
  bills: [],
  rules: [],
  lastSync: null,
};

export function useLedger() {
  const fetchLedger = useServerFn(getLedger);
  const q = useQuery({
    queryKey: ["ledger"],
    queryFn: () => fetchLedger(),
    staleTime: 30_000,
  });
  return { ...q, data: q.data ?? emptySnapshot };
}

export function useLedgerMutations() {
  const qc = useQueryClient();
  const invalidate = useCallback(() => qc.invalidateQueries({ queryKey: ["ledger"] }), [qc]);
  const entryFn = useServerFn(updateEntry);
  const accountFn = useServerFn(updateAccount);
  const ruleFn = useServerFn(saveRule);
  const delRuleFn = useServerFn(deleteRule);
  const applyFn = useServerFn(applyRules);
  const classifyFn = useServerFn(classifyEntry);

  return {
    updateEntry: useMutation({
      mutationFn: (v: Parameters<typeof updateEntry>[0]["data"]) => entryFn({ data: v }),
      onSuccess: invalidate,
    }),
    updateAccount: useMutation({
      mutationFn: (v: Parameters<typeof updateAccount>[0]["data"]) => accountFn({ data: v }),
      onSuccess: invalidate,
    }),
    saveRule: useMutation({
      mutationFn: (v: Parameters<typeof saveRule>[0]["data"]) => ruleFn({ data: v }),
      onSuccess: invalidate,
    }),
    deleteRule: useMutation({
      mutationFn: (id: string) => delRuleFn({ data: { id } }),
      onSuccess: invalidate,
    }),
    applyRules: useMutation({ mutationFn: () => applyFn(), onSuccess: invalidate }),
    classifyEntry: useMutation({
      mutationFn: (id: string) => classifyFn({ data: { id } }),
      onSuccess: invalidate,
    }),
  };
}

// ---------- helpers de período ----------

export function monthOf(e: LedgerEntry): string {
  return e.reference_month ?? e.date.slice(0, 7);
}

export function currentMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function monthLabel(m: string): string {
  const [y, mm] = m.split("-").map(Number);
  return new Date(y, (mm ?? 1) - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
}

export function shortMonthLabel(m: string): string {
  const [y, mm] = m.split("-").map(Number);
  return new Date(y, (mm ?? 1) - 1, 1).toLocaleDateString("pt-BR", { month: "short" });
}

/** Lançamentos que realmente afetam o resultado (fora transferências, pagamentos de fatura e aplicações). */
export function isResultFlow(e: LedgerEntry): boolean {
  return e.flow === "expense" || e.flow === "income";
}

export interface MonthTotals {
  income: number;
  expense: number;
  net: number;
  byEntity: Record<EntityId, number>;
  byCategory: { id: string; total: number }[];
  needsReview: number;
}

export function useMonthTotals(entries: LedgerEntry[], month: string): MonthTotals {
  return useMemo(() => {
    const rows = entries.filter((e) => monthOf(e) === month && isResultFlow(e));
    let income = 0;
    let expense = 0;
    const byEntity: Record<EntityId, number> = { pessoal: 0, archer: 0, luminare: 0 };
    const cat = new Map<string, number>();
    let needsReview = 0;

    for (const e of rows) {
      if (e.amount > 0) income += e.amount;
      else {
        const v = Math.abs(e.amount);
        expense += v;
        byEntity[e.entity] = (byEntity[e.entity] ?? 0) + v;
        cat.set(e.category, (cat.get(e.category) ?? 0) + v);
      }
      if (e.status === "review") needsReview++;
    }

    return {
      income,
      expense,
      net: income - expense,
      byEntity,
      byCategory: [...cat.entries()]
        .map(([id, total]) => ({ id, total }))
        .sort((a, b) => b.total - a.total),
      needsReview,
    };
  }, [entries, month]);
}

export function accountById(accounts: LedgerAccount[]): Map<string, LedgerAccount> {
  return new Map(accounts.map((a) => [a.id, a]));
}

export function availableMonths(entries: LedgerEntry[]): string[] {
  const set = new Set<string>();
  entries.forEach((e) => set.add(monthOf(e)));
  set.add(currentMonth());
  return [...set].sort().reverse();
}

/** Último mês, até o atual, com lançamentos (da conta, se informada). Sem nenhum: o atual. */
export function latestMonthWithEntries(entries: LedgerEntry[], accountId = "", current = currentMonth()): string {
  let latest = "";
  for (const e of entries) {
    if (accountId && e.account_id !== accountId) continue;
    const m = monthOf(e);
    if (m <= current && m > latest) latest = m;
  }
  return latest || current;
}
