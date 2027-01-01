import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  Check,
  ChevronRight,
  PiggyBank,
  RefreshCw,
  UtensilsCrossed,
  X,
} from "lucide-react";
import { Card } from "@/components/ledger/Money";
import { Button } from "@/components/ui/button";
import { useBudgetMutations, useBudgetOverview } from "@/hooks/useBudget";
import { monthLabel } from "@/hooks/useLedger";
import type {
  BudgetNotice,
  BudgetOverview,
  CategoryBudget,
  SyncStatus,
} from "@/core/budget/types";
import { categoryIcon } from "@/core/ledger/categories";
import { fmtBRL } from "@/core/format";
import { cn } from "@/lib/utils";
import { SaveDialog } from "./SaveDialog";
import { Bar, LoadError, Loading } from "./shared";

/** Topo do Início: o que precisa de ação, quanto ainda dá para gastar e quanto guardar. */
export function BudgetPanel() {
  const { data, isLoading, isError, refetch } = useBudgetOverview();
  const [saving, setSaving] = useState(false);

  if (isLoading) return <Loading text="Calculando seu mês…" />;
  if (!data)
    return (
      <LoadError
        text="Não consegui calcular seu mês."
        onRetry={() => refetch()}
      />
    );

  return (
    <div className="space-y-4">
      {isError && (
        <LoadError
          text="Não consegui atualizar. Os números podem estar velhos."
          onRetry={() => refetch()}
        />
      )}
      <Notices notices={data.notices} onSave={() => setSaving(true)} />
      {!data.notices.some((n) => n.kind === "sync_failed") && (
        <SyncWarning sync={data.sync} />
      )}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SpendingCard overview={data} />
        <div className="space-y-4">
          <SavingsCard overview={data} onSave={() => setSaving(true)} />
          <Ceilings categories={data.categories} />
        </div>
      </div>
      {saving && (
        <SaveDialog
          suggested={data.savings.toSaveNow || data.savings.remaining}
          onClose={() => setSaving(false)}
        />
      )}
    </div>
  );
}

function SpendingCard({ overview }: { overview: BudgetOverview }) {
  const s = overview.summary;
  const over = s.spent - s.limit;
  return (
    <Card>
      <p className="text-xs font-medium text-slate-500">
        Gasto pessoal em {monthLabel(s.month)}
      </p>
      <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
        <span
          className={cn(
            "text-3xl font-bold tabular-nums tracking-tight",
            over > 0 ? "text-rose-600" : "text-slate-900",
          )}
        >
          {fmtBRL(s.spent)}
        </span>
        <span className="text-sm text-slate-500">de {fmtBRL(s.limit)}</span>
      </p>
      <div className="mt-2">
        <Bar pct={s.usedPct} level={s.level} />
      </div>
      <div className="mt-3 rounded-2xl bg-slate-900 p-4 text-white">
        <p className="text-xs text-slate-300">Pode gastar por dia</p>
        <p className="text-2xl font-bold tabular-nums">{fmtBRL(s.perDay)}</p>
        <p className="mt-0.5 text-[11px] text-slate-400">
          {s.available < 0
            ? `Com o que ainda vai vencer, faltam ${fmtBRL(-s.available)} para caber no limite.`
            : `Sobram ${fmtBRL(s.available)} para ${s.daysLeft} ${s.daysLeft === 1 ? "dia" : "dias"}.`}
        </p>
      </div>
      <dl className="mt-3 space-y-1.5 text-sm">
        <div className="flex justify-between gap-2">
          <dt className="text-slate-500">Previsão de fechamento</dt>
          <dd
            className={cn(
              "font-semibold tabular-nums",
              s.forecastOverLimit > 0 ? "text-rose-600" : "text-slate-900",
            )}
          >
            {fmtBRL(s.forecast)}
          </dd>
        </div>
        {s.forecastOverLimit > 0 && (
          <p className="text-right text-[11px] text-rose-600">
            {fmtBRL(s.forecastOverLimit)} acima do limite
          </p>
        )}
        {s.committed > 0 && (
          <div className="flex justify-between gap-2">
            <dt className="text-slate-500">Ainda vai vencer neste mês</dt>
            <dd className="tabular-nums text-slate-700">
              {fmtBRL(s.committed)}
            </dd>
          </div>
        )}
      </dl>
    </Card>
  );
}

function SavingsCard({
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

function Ceilings({ categories }: { categories: CategoryBudget[] }) {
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

function Notices({
  notices,
  onSave,
}: {
  notices: BudgetNotice[];
  onSave: () => void;
}) {
  const { dismissNotice, sync } = useBudgetMutations();
  const [all, setAll] = useState(false);
  if (notices.length === 0) return null;
  const shown = all ? notices : notices.slice(0, 2);
  return (
    <section aria-label="Avisos" className="space-y-1.5">
      {shown.map((n) => (
        <div
          key={n.id}
          className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-amber-950">{n.title}</p>
            {n.body && (
              <p className="text-xs leading-snug text-amber-900">{n.body}</p>
            )}
            {n.kind === "save_goal" && (
              <Button
                size="sm"
                className="mt-1.5 h-7 rounded-full"
                onClick={onSave}
              >
                Já guardei
              </Button>
            )}
            {n.kind === "month_close" && (
              <Button asChild size="sm" className="mt-1.5 h-7 rounded-full">
                <Link
                  to="/fechamento"
                  search={{ mes: n.dedupe_key.slice("close:".length) }}
                >
                  Ver fechamento
                </Link>
              </Button>
            )}
            {n.kind === "google_failed" && (
              <Button asChild size="sm" className="mt-1.5 h-7 rounded-full">
                <Link to="/conta">Abrir Minha conta</Link>
              </Button>
            )}
            {n.kind === "sync_failed" && (
              <Button
                size="sm"
                className="mt-1.5 h-7 rounded-full"
                disabled={sync.isPending}
                onClick={() => sync.mutate()}
              >
                {sync.isPending ? "Atualizando…" : "Tentar de novo"}
              </Button>
            )}
          </div>
          <button
            type="button"
            onClick={() => dismissNotice.mutate(n.id)}
            disabled={dismissNotice.isPending}
            aria-label={`Dispensar aviso: ${n.title}`}
            className="-m-1 inline-flex shrink-0 items-center gap-0.5 rounded-lg p-1 text-[11px] font-medium text-amber-800 hover:bg-amber-100"
          >
            <X className="h-3.5 w-3.5" /> dispensar
          </button>
        </div>
      ))}
      {notices.length > 2 && (
        <button
          type="button"
          onClick={() => setAll(!all)}
          className="py-1 text-xs font-medium text-slate-500"
        >
          {all
            ? "ver menos"
            : notices.length === 3
              ? "ver mais 1 aviso"
              : `ver mais ${notices.length - 2} avisos`}
        </button>
      )}
    </section>
  );
}

const STALE_MS = 36 * 60 * 60 * 1000;

/** Só aparece quando a última atualização dos bancos falhou ou está velha. */
function SyncWarning({ sync }: { sync: SyncStatus }) {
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
