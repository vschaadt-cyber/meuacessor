import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowDownRight, ArrowUpRight, CalendarClock } from "lucide-react";
import { Card, Money } from "./Money";
import { MonthPicker } from "./MonthPicker";
import { EntityFilter, type EntityValue } from "./EntityFilter";
import { CategorySelect } from "./CategorySelect";
import { DetailSheet } from "./DetailPanel";
import { entryDisplay } from "@/core/ledger/display";
import { displayAccountName } from "@/core/ledger/cash";
import { useCategories } from "@/hooks/useCategories";
import { availableMonths, currentMonth, monthLabel, shortMonthLabel, useLedger, useLedgerMutations } from "@/hooks/useLedger";
import {
  averageSpending,
  computeSpending,
  previousMonths,
  spendingSeries,
  type SpendingCategory,
} from "@/core/ledger/spending";
import { GROUP_COLOR, GROUP_LABEL, GROUP_ORDER, categoryIcon } from "@/core/ledger/categories";
import { fmtBRL } from "@/core/format";
import type { LedgerEntry } from "@/core/ledger/types";

function fmtDate(d: string) {
  return new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" });
}

export function SpendingPage() {
  const { data, isLoading } = useLedger();
  const { categories } = useCategories();
  const { updateEntry } = useLedgerMutations();
  const [month, setMonth] = useState(currentMonth());
  const [entity, setEntity] = useState<EntityValue>("pessoal");
  const [openCat, setOpenCat] = useState<string | null>(null);

  const months = useMemo(() => availableMonths(data.entries), [data.entries]);
  const accMap = useMemo(() => new Map(data.accounts.map((a) => [a.id, a])), [data.accounts]);

  const spending = useMemo(
    () => computeSpending(data.entries, data.accounts, categories, month, entity),
    [data.entries, data.accounts, categories, month, entity],
  );

  const avg = useMemo(
    () => averageSpending(data.entries, data.accounts, categories, previousMonths(month, 3), entity),
    [data.entries, data.accounts, categories, month, entity],
  );

  const series = useMemo(() => {
    const list = [...previousMonths(month, 5), month];
    return spendingSeries(data.entries, data.accounts, categories, list, entity);
  }, [data.entries, data.accounts, categories, month, entity]);

  const variation = avg.total > 0 ? ((spending.total - avg.total) / avg.total) * 100 : null;
  const max = Math.max(1, ...spending.byCategory.map((c) => c.total));
  const groupTotal = Math.max(1, spending.byGroup.reduce((s, g) => s + g.total, 0));
  const seriesMax = Math.max(1, ...series.map((s) => s.total));
  const selected = spending.byCategory.find((c) => c.slug === openCat) ?? null;

  if (isLoading) return <p className="text-sm text-slate-500">Carregando seus gastos…</p>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <EntityFilter value={entity} onChange={setEntity} />
        <MonthPicker months={months} value={month} onChange={setMonth} />
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <p className="text-xs uppercase tracking-wide text-slate-500">Você gastou</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">{fmtBRL(spending.total)}</p>
          <p className="mt-1 text-xs capitalize text-slate-500">{monthLabel(month)}</p>
        </Card>
        <Card>
          <p className="text-xs uppercase tracking-wide text-slate-500">Comparado aos 3 meses anteriores</p>
          {variation == null ? (
            <p className="mt-1 text-sm text-slate-500">Sem histórico suficiente</p>
          ) : (
            <p
              className={`mt-1 flex items-center gap-1 text-2xl font-semibold tabular-nums ${
                variation > 0 ? "text-rose-600" : "text-emerald-600"
              }`}
            >
              {variation > 0 ? <ArrowUpRight className="h-5 w-5" /> : <ArrowDownRight className="h-5 w-5" />}
              {Math.abs(variation).toFixed(0)}%
            </p>
          )}
          <p className="mt-1 text-xs text-slate-500">média {fmtBRL(avg.total)}</p>
        </Card>
        <Card>
          <p className="text-xs uppercase tracking-wide text-slate-500">Precisa revisar</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">{spending.reviewRows.length}</p>
          <Link
            to="/extrato"
            search={{ conta: undefined }}
            className="mt-1 inline-block text-xs font-medium text-slate-600 underline underline-offset-2 hover:text-slate-900"
          >
            abrir a fila
          </Link>
        </Card>
      </div>

      {spending.upcoming.length > 0 && (
        <Card className="flex flex-wrap items-center justify-between gap-2 border-dashed">
          <p className="flex items-center gap-2 text-sm text-slate-600">
            <CalendarClock className="h-4 w-4 text-slate-400" />
            Previstos no mês ({spending.upcoming.length} lançamentos com data futura)
          </p>
          <Money value={spending.upcomingTotal} className="text-sm font-semibold text-slate-700" />
        </Card>
      )}

      <Card className="space-y-3">
        <p className="text-sm font-semibold text-slate-800">No que você gastou</p>
        {spending.byCategory.length === 0 && <p className="text-sm text-slate-500">Nenhum gasto neste mês.</p>}
        <ul className="space-y-2.5">
          {spending.byCategory.map((c) => {
            const Icon = categoryIcon(c.icon);
            const share = (c.total / Math.max(1, spending.total)) * 100;
            const average = avg.byCategory.get(c.slug) ?? 0;
            return (
              <li key={c.slug}>
                <button type="button" onClick={() => setOpenCat(c.slug)} className="w-full text-left">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="flex min-w-0 items-center gap-2 text-slate-700">
                      <Icon className="h-4 w-4 shrink-0" style={{ color: c.color }} />
                      <span className="truncate">{c.label}</span>
                      <span className="text-xs text-slate-400">{share.toFixed(0)}%</span>
                    </span>
                    <Money value={c.total} className="shrink-0 text-sm font-medium text-slate-800" />
                  </div>
                  <div className="relative mt-1 h-2.5 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${(c.total / max) * 100}%`, background: c.color }}
                    />
                    {average > 0 && (
                      <span
                        title={`média 3 meses: ${fmtBRL(average)}`}
                        className="absolute top-0 h-full w-0.5 bg-slate-500/70"
                        style={{ left: `${Math.min(100, (average / max) * 100)}%` }}
                      />
                    )}
                  </div>
                  {c.budget ? (
                    <p className="mt-1 text-[11px] text-slate-500">
                      {fmtBRL(c.total)} de {fmtBRL(c.budget)} do orçamento
                      {c.total > c.budget && <span className="ml-1 font-medium text-rose-600">estourou</span>}
                    </p>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      </Card>

      <Card className="space-y-2">
        <p className="text-sm font-semibold text-slate-800">Essenciais × Estilo de vida × Financeiro × Outros</p>
        <div className="flex h-4 overflow-hidden rounded-full bg-slate-100">
          {spending.byGroup.map((g) =>
            g.total <= 0 ? null : (
              <div
                key={g.group}
                title={`${GROUP_LABEL[g.group]}: ${fmtBRL(g.total)}`}
                style={{ width: `${(g.total / groupTotal) * 100}%`, background: GROUP_COLOR[g.group] }}
              />
            ),
          )}
        </div>
        <div className="flex flex-wrap gap-3 text-xs text-slate-600">
          {spending.byGroup.map((g) => (
            <span key={g.group} className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ background: GROUP_COLOR[g.group] }} />
              {GROUP_LABEL[g.group]} {fmtBRL(g.total)}
            </span>
          ))}
        </div>
      </Card>

      <Card className="space-y-3">
        <p className="text-sm font-semibold text-slate-800">Últimos 6 meses</p>
        <div className="flex items-end gap-3 overflow-x-auto pb-1">
          {series.map((s) => (
            <div key={s.month} className="flex min-w-[52px] flex-1 flex-col items-center gap-1">
              <span className="text-[11px] tabular-nums text-slate-500">{fmtBRL(s.total)}</span>
              <div className="flex h-36 w-8 flex-col-reverse overflow-hidden rounded-md bg-slate-100">
                {GROUP_ORDER.map((g) => {
                  const v = s[g] ?? 0;
                  if (v <= 0) return null;
                  return (
                    <div
                      key={g}
                      title={`${GROUP_LABEL[g]}: ${fmtBRL(v)}`}
                      style={{ height: `${(v / seriesMax) * 100}%`, background: GROUP_COLOR[g] }}
                    />
                  );
                })}
              </div>
              <span className="text-[11px] capitalize text-slate-500">{shortMonthLabel(s.month)}</span>
            </div>
          ))}
        </div>
      </Card>

      <Card className="space-y-2">
        <p className="text-sm font-semibold text-slate-800">Onde você mais gastou</p>
        {spending.byMerchant.length === 0 ? (
          <p className="text-sm text-slate-500">Sem estabelecimentos neste mês.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {spending.byMerchant.map((m) => (
              <li key={m.name} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="min-w-0 truncate text-slate-700">{m.name}</span>
                <span className="shrink-0 text-xs text-slate-400">{m.count}x</span>
                <Money value={m.total} className="shrink-0 font-medium text-slate-800" />
              </li>
            ))}
          </ul>
        )}
      </Card>

      <DetailSheet
        open={Boolean(selected)}
        onClose={() => setOpenCat(null)}
        title={selected?.label ?? ""}
        subtitle={`Gastos de ${monthLabel(month)}`}
        total={selected?.total ?? 0}
        count={selected?.count ?? 0}
      >
        <CategoryEntries
          rows={selected?.rows ?? []}
          accountName={(id) => displayAccountName(accMap.get(id)?.name)}
          onChange={(id, category) =>
            updateEntry.mutate({ id, patch: { category, status: "classified" }, learn: false })
          }
        />
      </DetailSheet>
    </div>
  );
}

function CategoryEntries({
  rows,
  accountName,
  onChange,
}: {
  rows: LedgerEntry[];
  accountName: (id: string) => string;
  onChange: (id: string, category: string) => void;
}) {
  if (rows.length === 0) return <p className="py-6 text-sm text-slate-500">Nenhum lançamento nesta categoria.</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {[...rows]
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((e) => {
          const view = entryDisplay(e);
          return (
            <li key={e.id} className="flex items-start justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm text-slate-800" title={view.title}>
                  {view.isPix && <span className="mr-1 text-teal-600">◆</span>}
                  {view.label}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {fmtDate(e.date)} · {accountName(e.account_id)}
                </p>
                <CategorySelect
                  value={e.category}
                  onChange={(slug) => slug !== e.category && onChange(e.id, slug)}
                  className="mt-1 h-7 rounded border border-slate-200 bg-white px-1 text-xs text-slate-700"
                />
              </div>
              <Money value={e.amount} signed className="shrink-0 text-sm font-medium" />
            </li>
          );
        })}
    </ul>
  );
}

export type { SpendingCategory };
