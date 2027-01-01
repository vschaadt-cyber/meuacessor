import { useMemo } from "react";
import { Download, Scissors } from "lucide-react";
import { Card, SectionTitle } from "@/components/ledger/Money";
import { MonthPicker } from "@/components/ledger/MonthPicker";
import { Button } from "@/components/ui/button";
import { useBudgetMutations, useMonthClose } from "@/hooks/useBudget";
import { monthLabel } from "@/hooks/useLedger";
import type { MonthClose } from "@/core/budget/types";
import { fmtBRL } from "@/core/format";
import { cn } from "@/lib/utils";
import { LoadError, Loading } from "./shared";
import { lastMonths } from "./months";

export function ClosePage({
  month,
  onMonth,
}: {
  month: string;
  onMonth: (m: string) => void;
}) {
  const q = useMonthClose(month);
  const { exportCsv } = useBudgetMutations();
  const months = useMemo(() => {
    const list = lastMonths(13);
    return list.includes(month) ? list : [...list, month];
  }, [month]);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <MonthPicker months={months} value={month} onChange={onMonth} />
        <Button
          variant="outline"
          disabled={exportCsv.isPending}
          onClick={() => exportCsv.mutate(month)}
        >
          <Download /> {exportCsv.isPending ? "Gerando…" : "Exportar planilha"}
        </Button>
      </div>
      {q.isLoading ? (
        <Loading text="Fechando o mês…" />
      ) : !q.data ? (
        <LoadError
          text="Não consegui fechar este mês."
          onRetry={() => q.refetch()}
        />
      ) : (
        <CloseReport data={q.data} />
      )}
    </div>
  );
}

function CloseReport({ data }: { data: MonthClose }) {
  const over = data.spent - data.limit;
  const subsTotal = data.subscriptions.reduce((s, x) => s + x.monthlyAmount, 0);
  return (
    <>
      <Card>
        {!data.closed && (
          <p className="mb-2 text-xs text-amber-700">
            O mês ainda não terminou: é uma parcial.
          </p>
        )}
        <p className="text-xs text-slate-500">
          Gasto em {monthLabel(data.month)}
        </p>
        <p
          className={cn(
            "text-2xl font-bold tabular-nums",
            over > 0 ? "text-rose-600" : "text-slate-900",
          )}
        >
          {fmtBRL(data.spent)}
        </p>
        <p className="text-xs text-slate-500">
          Limite {fmtBRL(data.limit)} ·{" "}
          {over > 0 ? `passou ${fmtBRL(over)}` : `sobrou ${fmtBRL(-over)}`}
        </p>
        <p className="mt-2 text-sm text-slate-700">
          Guardado:{" "}
          <strong className="tabular-nums">{fmtBRL(data.saved)}</strong> de{" "}
          {fmtBRL(data.goal)}
        </p>
      </Card>

      <section>
        <SectionTitle title="3 cortes para o próximo mês" />
        <Card>
          {data.cuts.length === 0 ? (
            <p className="text-sm text-slate-500">Nenhum corte para sugerir.</p>
          ) : (
            <ol className="space-y-3">
              {data.cuts.map((c) => (
                <li key={c.title} className="flex items-start gap-3">
                  <Scissors className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-900">
                      {c.title}
                    </p>
                    <p className="text-xs text-slate-500">{c.detail}</p>
                  </div>
                  <p className="shrink-0 text-sm font-semibold tabular-nums text-emerald-600">
                    {fmtBRL(c.monthlySaving)}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </section>

      <section>
        <SectionTitle title="O que passou do teto" />
        <Card>
          {data.overBudget.length === 0 ? (
            <p className="text-sm text-slate-500">Nada passou do teto.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.overBudget.map((o) => (
                <li
                  key={o.label}
                  className="flex items-center justify-between gap-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm text-slate-800">{o.label}</p>
                    <p className="text-[11px] text-slate-500">
                      {fmtBRL(o.spent)} de {fmtBRL(o.budget)}
                    </p>
                  </div>
                  <p className="shrink-0 text-sm font-semibold tabular-nums text-rose-600">
                    +{fmtBRL(o.excess)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>

      <section>
        <SectionTitle
          title="Assinaturas"
          hint={subsTotal > 0 ? `${fmtBRL(subsTotal)} por mês` : undefined}
        />
        <Card>
          {data.subscriptions.length === 0 ? (
            <p className="text-sm text-slate-500">
              Nenhuma assinatura encontrada.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.subscriptions.map((s, i) => (
                <li
                  key={`${s.description}:${i}`}
                  className="flex items-center justify-between gap-3 py-2 text-sm"
                >
                  <span className="min-w-0 truncate text-slate-800">
                    {s.description}
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums">
                    {fmtBRL(s.monthlyAmount)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>
    </>
  );
}
