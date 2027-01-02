import { useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown } from "lucide-react";
import { Card } from "@/components/ledger/Money";
import { useCashOutlook } from "@/hooks/useFinanceHelper";
import { fmtBRL } from "@/core/format";
import { cn } from "@/lib/utils";
import { dayMonth, LoadError, Loading } from "./shared";

/** "O dinheiro em conta cobre o que vence nas próximas semanas?" */
export function CashOutlookCard() {
  const { data, isLoading, refetch } = useCashOutlook();
  const [open, setOpen] = useState(false);
  if (isLoading)
    return <Loading text="Conferindo se o dinheiro cobre as contas…" />;
  if (!data)
    return (
      <LoadError
        text="Não consegui conferir se o dinheiro cobre as contas."
        onRetry={() => refetch()}
      />
    );

  const { gap } = data;
  const partial = data.items.some(
    (i) => i.partial && (!gap || i.date <= gap.by),
  );
  return (
    <Card className={gap ? "border-rose-200" : undefined}>
      <p className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
        {gap ? (
          <AlertTriangle className="h-4 w-4 text-rose-600" />
        ) : (
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
        )}
        O dinheiro cobre as contas?
      </p>
      {gap ? (
        <>
          <p className="mt-1 text-xl font-bold tracking-tight text-rose-700">
            Faltam {fmtBRL(gap.missing)} até {dayMonth(gap.by)}
          </p>
          <p className="mt-1 text-sm text-slate-600">
            Vencem {fmtBRL(gap.due)} e há {fmtBRL(data.cash)} nas contas.
          </p>
          {gap.usualIncome != null && (
            <p className="mt-1 text-sm text-slate-600">
              Nos últimos meses costumaram entrar {fmtBRL(gap.usualIncome)}{" "}
              neste período
              {gap.usualIncome >= gap.missing
                ? partial
                  ? ", o que pode não bastar com fatura ainda aberta."
                  : ", o que cobriria."
                : `. Ainda assim faltariam ${fmtBRL(gap.missing - gap.usualIncome)}.`}
            </p>
          )}
        </>
      ) : (
        <p className="mt-1 text-sm text-slate-700">
          Sim. Vencem {fmtBRL(data.out)} até {dayMonth(data.until)} e há{" "}
          {fmtBRL(data.cash)} nas contas.
        </p>
      )}
      {partial && (
        <p className="mt-1 text-xs text-slate-500">
          Há fatura de cartão ainda aberta: o valor pode subir até o banco
          fechar.
        </p>
      )}
      {data.items.length > 0 && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="mt-2 inline-flex min-h-10 items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
        >
          {open ? "Fechar" : "Ver dia a dia"}{" "}
          <ChevronDown className={cn("h-3.5 w-3.5", open && "rotate-180")} />
        </button>
      )}
      {open && (
        <ul className="divide-y divide-slate-100">
          {data.items.map((i, n) => (
            <li key={n} className="flex items-center gap-3 py-2 text-sm">
              <span className="w-10 shrink-0 text-xs text-slate-500">
                {dayMonth(i.date)}
              </span>
              <span className="min-w-0 flex-1 truncate text-slate-800">
                {i.description}
              </span>
              <span className="shrink-0 text-right">
                <span
                  className={cn(
                    "block tabular-nums",
                    i.amount > 0 ? "text-emerald-700" : "text-slate-900",
                  )}
                >
                  {fmtBRL(i.amount)}
                </span>
                <span
                  className={cn(
                    "block text-[11px] tabular-nums",
                    i.balance < 0 ? "text-rose-600" : "text-slate-500",
                  )}
                >
                  saldo {fmtBRL(i.balance)}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
