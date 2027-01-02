/** Movimentações: filtros rápidos e agrupamento por dia. Funções puras, testadas em statement.test.ts. */
import { entryDisplay } from "./display";
import type { AccountKind, LedgerEntry } from "./types";

export type QuickFilter = "tudo" | "entradas" | "saidas" | "pix" | "cartao" | "revisar";

export const QUICK_FILTERS: { id: QuickFilter; label: string }[] = [
  { id: "tudo", label: "Tudo" },
  { id: "entradas", label: "Entradas" },
  { id: "saidas", label: "Saídas" },
  { id: "pix", label: "Pix" },
  { id: "cartao", label: "Cartão" },
  { id: "revisar", label: "Sem categoria" },
];

export const isQuickFilter = (v: unknown): v is QuickFilter => QUICK_FILTERS.some((f) => f.id === v);

/** Entrada e saída olham o dinheiro de verdade: transferência, fatura e aplicação ficam de fora. */
export const isResult = (e: Pick<LedgerEntry, "flow">) => e.flow === "income" || e.flow === "expense";

export function matchesQuick(e: LedgerEntry, kind: AccountKind | undefined, filter: QuickFilter): boolean {
  switch (filter) {
    case "entradas":
      return isResult(e) && e.amount > 0;
    case "saidas":
      return isResult(e) && e.amount < 0;
    case "pix":
      return entryDisplay(e).isPix;
    case "cartao":
      return kind === "card";
    case "revisar":
      return e.status === "review";
    default:
      return true;
  }
}

/** Espera a lista já ordenada por data. */
export function groupByDay(rows: LedgerEntry[]): { date: string; rows: LedgerEntry[] }[] {
  const out: { date: string; rows: LedgerEntry[] }[] = [];
  for (const e of rows) {
    const last = out[out.length - 1];
    if (last?.date === e.date) last.rows.push(e);
    else out.push({ date: e.date, rows: [e] });
  }
  return out;
}

export function inAndOut(rows: LedgerEntry[]): { in: number; out: number } {
  let income = 0;
  let out = 0;
  for (const e of rows) {
    if (!isResult(e)) continue;
    if (e.amount > 0) income += Math.round(e.amount * 100);
    else out -= Math.round(e.amount * 100);
  }
  return { in: income / 100, out: out / 100 };
}
