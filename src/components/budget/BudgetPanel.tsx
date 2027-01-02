import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Check,
  ChevronRight,
  PiggyBank,
  RefreshCw,
  UtensilsCrossed,
} from "lucide-react";
import { Card } from "@/components/ledger/Money";
import { Button } from "@/components/ui/button";
import { useBudgetMutations } from "@/hooks/useBudget";
import type {
  BudgetOverview,
  CategoryBudget,
  SyncStatus,
} from "@/core/budget/types";
import { categoryIcon } from "@/core/ledger/categories";
import { fmtBRL } from "@/core/format";
import { cn } from "@/lib/utils";
import { Bar } from "./shared";

export function SavingsCard({
  overview,
  onSave,
}: {
  overview: BudgetOverview;
  onSave: () => void;
}) {
  const s = overview.savings;
  const done = s.goal > 0 && s.saved >= s.goal;
  return (
    <Card>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <PiggyBank className="h-4 w-4" /> Guardado no mês
          </p>
          <p className="mt-0.5">
            <span className="text-xl font-bold tabular-nums text-slate-900">
              {fmtBRL(s.saved)}
            </span>{" "}
            <span className="text-sm text-slate-500">de {fmtBRL(s.goal)}</span>
          </p>
        </div>
        <Button
          onClick={onSave}
          variant={done ? "outline" : "default"}
          className="h-10 shrink-0 rounded-full"
        >
          <Check /> Já guardei
        </Button>
      </div>
      <div className="mt-2">
        <Bar pct={s.goal > 0 ? (s.saved / s.goal) * 100 : 0} level={null} />
      </div>
      <p
        className={cn(
          "mt-2 text-xs",
          s.toSaveNow >= 1 ? "font-medium text-amber-700" : "text-slate-500",
        )}
      >
        {done
          ? "Meta do mês batida."
          : s.toSaveNow >= 1
            ? `O salário entrou: guarde ${fmtBRL(s.toSaveNow)} agora.`
            : `Faltam ${fmtBRL(s.remaining)} para a meta.`}
      </p>
    </Card>
  );
}

export function Ceilings({ categories }: { categories: CategoryBudget[] }) {
  const [all, setAll] = useState(false);
  const withBudget = categories.filter((c) => c.budget != null || c.highlight);
  const shown = all ? withBudget : withBudget.slice(0, 4);
  return (
    <Card>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">
          Tetos por categoria
        </h2>
        <Link
          to="/metas"
          className="inline-flex items-center text-xs font-medium text-slate-500 hover:text-slate-900"
        >
          metas <ChevronRight className="h-3.5 w-3.5" />
        </Link>
      </div>
      {withBudget.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500">
          Nenhum teto definido.{" "}
          <Link to="/metas" className="font-medium text-slate-900 underline">
            Definir em Metas
          </Link>
        </p>
      ) : (
        <ul className="mt-2 space-y-2">
          {shown.map((c) => (
            <CeilingRow key={c.category_id} c={c} />
          ))}
        </ul>
      )}
      {withBudget.length > 4 && (
        <button
          type="button"
          onClick={() => setAll(!all)}
          className="mt-2 py-1 text-xs font-medium text-slate-500"
        >
          {all ? "ver menos" : `ver todas (${withBudget.length})`}
        </button>
      )}
    </Card>
  );
}

function CeilingRow({ c }: { c: CategoryBudget }) {
  const Icon = c.highlight ? UtensilsCrossed : categoryIcon(c.icon);
  return (
    <li
      className={cn(
        c.highlight && "rounded-xl border border-rose-200 bg-rose-50/50 p-2.5",
      )}
    >
      <div className="flex items-center justify-between gap-2 text-sm">
        <span
          className={cn(
            "flex min-w-0 items-center gap-2 text-slate-700",
            c.highlight && "font-semibold",
          )}
        >
          <Icon className="h-4 w-4 shrink-0" style={{ color: c.color }} />
          <span className="truncate">{c.label}</span>
        </span>
        <span className="shrink-0 tabular-nums text-slate-900">
          {fmtBRL(c.spent)}
          {c.budget != null && (
            <span className="text-xs text-slate-400">
              {" "}
              / {fmtBRL(c.budget)}
            </span>
          )}
        </span>
      </div>
      {c.budget != null ? (
        <div className="mt-1">
          <Bar pct={c.usedPct ?? 0} level={c.level} color={c.color} />
        </div>
      ) : (
        <p className="mt-0.5 text-[11px] text-slate-500">Sem teto definido</p>
      )}
      {(c.committed > 0 || (c.budget != null && c.spent > c.budget)) && (
        <p className="mt-0.5 text-[11px] text-slate-500">
          {c.budget != null && c.spent > c.budget && (
            <span className="font-medium text-rose-600">
              passou {fmtBRL(c.spent - c.budget)}{" "}
            </span>
          )}
          {c.committed > 0 && <>+ {fmtBRL(c.committed)} a vencer</>}
        </p>
      )}
    </li>
  );
}

const STALE_MS = 36 * 60 * 60 * 1000;

/** Só aparece quando a última atualização dos bancos falhou ou está velha. */
export function SyncWarning({ sync }: { sync: SyncStatus }) {
  const { sync: run } = useBudgetMutations();
  if (sync.running) return null;
  const success = sync.lastSuccessAt ? Date.parse(sync.lastSuccessAt) : 0;
  const failed =
    Boolean(sync.lastError) &&
    (sync.lastAttemptAt ? Date.parse(sync.lastAttemptAt) : 0) >= success;
  const stale = Date.now() - success > STALE_MS;
  if (!failed && !stale) return null;
  const when = sync.lastSuccessAt
    ? new Date(sync.lastSuccessAt).toLocaleString("pt-BR", {
        timeZone: "America/Sao_Paulo",
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;
  return (
    <div className="flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-white p-3">
      <RefreshCw
        className={cn(
          "h-4 w-4 shrink-0 text-slate-500",
          run.isPending && "animate-spin",
        )}
      />
      <p className="min-w-0 flex-1 text-xs text-slate-600">
        {failed ? "A atualização dos bancos falhou. " : ""}
        {when
          ? `Números de ${when}.`
          : "Os bancos ainda não foram atualizados."}
      </p>
      <Button
        size="sm"
        variant="outline"
        disabled={run.isPending}
        onClick={() => run.mutate()}
      >
        Atualizar
      </Button>
    </div>
  );
}
