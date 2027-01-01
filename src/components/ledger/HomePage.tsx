import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertCircle, ArrowDownLeft, ArrowUpRight, CalendarClock, Check, ChevronRight, RefreshCw, Zap } from "lucide-react";
import { Area, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { Card } from "./Money";
import { BudgetPanel } from "@/components/budget/BudgetPanel";
import { EntityFilter, type EntityValue } from "./EntityFilter";
import { currentMonth, monthLabel, useLedger } from "@/hooks/useLedger";
import { todayISO } from "@/core/ledger/spending";
import { fmtBRL } from "@/core/format";
import {
  addDays,
  bankGroups,
  cardSummaries,
  monthFlow,
  pixSummary,
  upcomingItems,
  type BankBrand,
  type UpcomingItem,
} from "@/core/ledger/home";
import { getMonthBills, setBillPaid, setRecurringPaid, type MonthBill } from "@/functions/recurring.functions";
import { syncBank } from "@/functions/bank.functions";
import { cn } from "@/lib/utils";

const MONTHS_SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** "2026-12-10" -> "10 dez" sem passar por fuso horário. */
function shortDate(iso: string) {
  const [, m, d] = iso.split("-").map(Number);
  return `${String(d).padStart(2, "0")} ${MONTHS_SHORT[(m ?? 1) - 1]}`;
}

function relativeDay(iso: string, today: string) {
  if (iso === today) return "hoje";
  if (iso === addDays(today, 1)) return "amanhã";
  return shortDate(iso);
}

function nextMonth(month: string) {
  const [y, m] = month.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

export function HomePage() {
  return (
    <div className="space-y-4 sm:space-y-5">
      <BudgetPanel />
      <HomeDetails />
    </div>
  );
}

function HomeDetails() {
  const { data, isLoading, refetch } = useLedger();
  const [entity, setEntity] = useState<EntityValue>("all");
  const today = todayISO();
  const month = currentMonth();
  const qc = useQueryClient();

  const fetchBills = useServerFn(getMonthBills);
  const billPaidFn = useServerFn(setBillPaid);
  const recPaidFn = useServerFn(setRecurringPaid);
  const syncFn = useServerFn(syncBank);

  const billQueries = useQueries({
    queries: [month, nextMonth(month)].map((m) => ({
      queryKey: ["month-bills", m],
      queryFn: () => fetchBills({ data: { month: m } }),
      staleTime: 30_000,
    })),
  });
  const monthBills: MonthBill[] = useMemo(
    () => billQueries.flatMap((q) => q.data ?? []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [billQueries[0]?.data, billQueries[1]?.data],
  );

  const banks = useMemo(() => bankGroups(data.accounts), [data.accounts]);
  const cash = banks.reduce((s, b) => s + b.balance, 0);
  const cards = useMemo(() => cardSummaries(data.accounts, data.bills, data.entries, today), [data.accounts, data.bills, data.entries, today]);
  const cardsOpen = cards.reduce((s, c) => s + (c.monthBill ?? 0), 0);

  const scoped = useMemo(
    () => data.entries.filter((e) => entity === "all" || e.entity === entity),
    [data.entries, entity],
  );
  const pix = useMemo(() => pixSummary(scoped, data.accounts, month, today), [scoped, data.accounts, month, today]);

  const upcoming = useMemo(
    () => upcomingItems(monthBills, data.entries, data.accounts, cards, today, addDays(today, 45), entity),
    [monthBills, data.entries, data.accounts, cards, today, entity],
  );
  const upcomingAll = useMemo(
    () => upcomingItems(monthBills, data.entries, data.accounts, cards, today, addDays(today, 45)),
    [monthBills, data.entries, data.accounts, cards, today],
  );
  const flow = useMemo(
    () => monthFlow(data.entries, data.accounts, month, today, upcomingAll),
    [data.entries, data.accounts, month, today, upcomingAll],
  );
  const reviewCount = useMemo(
    () => scoped.filter((e) => e.status === "review" && e.date <= today && e.date.slice(0, 7) === month).length,
    [scoped, today, month],
  );

  const week = upcoming.filter((u) => u.date <= addDays(today, 7));
  const weekOut = week.filter((u) => u.amount < 0).reduce((s, u) => s - u.amount, 0);
  const later = upcoming.find((u) => u.date > addDays(today, 7));

  const markPaid = useMutation({
    mutationFn: async (u: UpcomingItem) => {
      if (u.kind === "fatura") return billPaidFn({ data: { id: u.refId, paid: true } });
      return recPaidFn({ data: { recurring_id: u.refId, month: u.date.slice(0, 7), paid: true } });
    },
    onSuccess: () => {
      toast.success("Marcado como pago.");
      qc.invalidateQueries({ queryKey: ["budget"] });
      qc.invalidateQueries({ queryKey: ["month-bills"] });
      qc.invalidateQueries({ queryKey: ["ledger"] });
    },
    onError: () => toast.error("Não consegui marcar como pago."),
  });

  const sync = useMutation({
    mutationFn: () => syncFn({ data: { refresh: true } }),
    onSuccess: async () => {
      await Promise.all([
        refetch(),
        qc.invalidateQueries({ queryKey: ["month-bills"] }),
        qc.invalidateQueries({ queryKey: ["budget"] }),
      ]);
      toast.success("Bancos atualizados.");
    },
    onError: (e: Error) => toast.error(e.message || "Não consegui atualizar os bancos."),
  });

  if (isLoading) return <p className="text-sm text-slate-500">Carregando seus dados…</p>;

  const lastSync = data.lastSync
    ? new Date(data.lastSync).toLocaleString("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
    : null;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Saldo */}
      <section className="overflow-hidden rounded-3xl bg-slate-900 p-5 text-white shadow-lg sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-slate-300">Disponível hoje nas contas</p>
            <p className="mt-1 text-3xl font-bold tabular-nums tracking-tight sm:text-4xl">{fmtBRL(cash)}</p>
            <p className="mt-1 text-xs text-slate-400">
              {cardsOpen > 0 ? <>Próximas faturas dos cartões: {fmtBRL(cardsOpen)}</> : "Nenhuma fatura a pagar"}
            </p>
          </div>
          <button
            type="button"
            onClick={() => sync.mutate()}
            disabled={sync.isPending}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-white/20 disabled:opacity-60"
            title={lastSync ? `Última atualização: ${lastSync}` : undefined}
          >
            <RefreshCw className={cn("h-3.5 w-3.5", sync.isPending && "animate-spin")} />
            {sync.isPending ? "Atualizando" : "Atualizar"}
          </button>
        </div>
        <div className="-mx-1 mt-4 flex gap-2 overflow-x-auto px-1 pb-1">
          {banks.map((b) => (
            <Link
              key={b.brand.key}
              to="/extrato"
              search={{ conta: b.accountIds.length === 1 ? b.accountIds[0] : undefined }}
              className="flex min-w-[9.5rem] shrink-0 items-center gap-2.5 rounded-2xl bg-white/10 px-3 py-2.5 transition hover:bg-white/15"
            >
              <BrandDot brand={b.brand} />
              <div className="min-w-0">
                <p className="truncate text-[11px] text-slate-300">{b.brand.name}</p>
                <p className="text-sm font-semibold tabular-nums">{fmtBRL(b.balance)}</p>
              </div>
            </Link>
          ))}
          {banks.length === 0 && (
            <Link to="/importar" className="text-sm text-slate-300 underline">
              Conectar um banco
            </Link>
          )}
        </div>
        {lastSync && <p className="mt-2 text-[11px] text-slate-500">Atualizado em {lastSync}</p>}
      </section>

      {/* Cartões */}
      {cards.length > 0 && (
        <Card>
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900">Cartões de crédito</h2>
            <Link to="/cartoes" className="inline-flex items-center text-xs font-medium text-slate-500 hover:text-slate-900">
              ver faturas <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {cards.map((c) => (
              <div key={c.account.id} className="rounded-2xl border border-slate-200/80 p-3.5">
                <div className="flex items-center gap-2.5">
                  <BrandDot brand={c.brand} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-900">{c.brand.name}</p>
                    <p className="text-[11px] text-slate-500">
                      {c.nextDue ? `vence ${shortDate(c.nextDue)}` : "vencimento não informado"}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-slate-500">
                      {c.nextDue ? `fatura de ${monthLabel(c.nextDue.slice(0, 7)).split(" ")[0]}` : "fatura"}
                      {c.monthBill != null && (c.billClosed ? " · fechada" : " · parcial")}
                    </p>
                    <p className="text-base font-semibold tabular-nums text-slate-900">{c.monthBill != null ? fmtBRL(c.monthBill) : "—"}</p>
                  </div>
                </div>
                {c.usedPct != null && (
                  <div className="mt-3">
                    <div className="h-1.5 rounded-full bg-slate-100">
                      <div
                        className={cn(
                          "h-1.5 rounded-full",
                          c.usedPct > 80 ? "bg-rose-500" : c.usedPct > 50 ? "bg-amber-500" : "bg-emerald-500",
                        )}
                        style={{ width: `${Math.max(2, c.usedPct)}%`, background: c.usedPct <= 50 ? c.brand.color : undefined }}
                      />
                    </div>
                    <p className="mt-1 flex justify-between text-[11px] text-slate-500">
                      <span>{c.usedPct.toFixed(0)}% do limite usado</span>
                      <span>{fmtBRL(c.available ?? 0)} livres</span>
                    </p>
                  </div>
                )}
                {c.totalOwed > 0 && (
                  <p className="mt-2 flex justify-between border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                    <span>Total devido, com parcelas futuras</span>
                    <span className="tabular-nums">{fmtBRL(c.totalOwed)}</span>
                  </p>
                )}
                {c.closedUnpaid && c.closedUnpaid.due_date !== c.nextDue && (
                  <p className="mt-2 rounded-lg bg-amber-50 px-2 py-1 text-[11px] text-amber-800">
                    Fatura fechada de {fmtBRL(Math.abs(c.closedUnpaid.total))} vence {shortDate(c.closedUnpaid.due_date as string)}
                  </p>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <p className="text-sm font-semibold text-slate-700">{monthLabel(month)}</p>
        <EntityFilter value={entity} onChange={setEntity} />
      </div>

      {/* Vencimentos */}
      <Card>
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <CalendarClock className="h-4 w-4 text-slate-500" /> Vence nos próximos 7 dias
          </h2>
          {weekOut > 0 && <span className="text-sm font-semibold tabular-nums text-rose-600">{fmtBRL(weekOut)}</span>}
        </div>
        {week.length === 0 ? (
          <p className="text-sm text-slate-500">
            Nada vence nesta semana.
            {later && (
              <>
                {" "}
                Próximo: {later.description}, {fmtBRL(Math.abs(later.amount))} em {shortDate(later.date)}.
              </>
            )}
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {week.map((u) => (
              <li key={`${u.kind}:${u.refId}:${u.date}`} className="flex items-center gap-3 py-2.5">
                <div className="w-14 shrink-0 text-xs font-medium text-slate-500">{relativeDay(u.date, today)}</div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-slate-900">{u.description}</p>
                  <p className="text-[11px] text-slate-400">
                    {u.kind === "fatura" ? "Fatura de cartão" : u.kind === "recorrente" ? "Conta fixa" : "Lançamento agendado"}
                  </p>
                </div>
                <span className={cn("text-sm font-semibold tabular-nums", u.amount < 0 ? "text-slate-900" : "text-emerald-600")}>
                  {fmtBRL(Math.abs(u.amount))}
                </span>
                {u.kind !== "previsto" && !u.refId.startsWith("open:") && (
                  <button
                    type="button"
                    onClick={() => markPaid.mutate(u)}
                    disabled={markPaid.isPending}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-slate-200 px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    <Check className="h-3.5 w-3.5" /> Pago
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <Link to="/contas" className="mt-2 inline-flex items-center text-xs font-medium text-slate-500 hover:text-slate-900">
          todas as contas do mês <ChevronRight className="h-3.5 w-3.5" />
        </Link>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        {/* Fluxo do mês */}
        <Card className="lg:col-span-3">
          <h2 className="text-base font-semibold text-slate-900">Fluxo do mês</h2>
          <p className="text-xs text-slate-500">Quanto entrou menos quanto saiu das contas, somado dia a dia. Tracejado é o previsto.</p>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Saldo hoje" value={flow.current} />
            <Stat label="Recebido" value={flow.received} tone="in" />
            <Stat label="Pago" value={flow.paid} tone="out" />
            <Stat label="Saldo previsto no fim" value={flow.projectedEnd} strong />
          </div>
          <div className="mt-3 h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={flow.series} margin={{ top: 6, right: 6, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="realizedFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0f172a" stopOpacity={0.18} />
                    <stop offset="100%" stopColor="#0f172a" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <XAxis dataKey="day" tickLine={false} axisLine={false} fontSize={11} interval={4} />
                <YAxis
                  tickFormatter={(v: number) => (Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : String(Math.round(v)))}
                  tickLine={false}
                  axisLine={false}
                  fontSize={11}
                  width={36}
                />
                <ReferenceLine y={0} stroke="#e2e8f0" />
                <Tooltip
                  formatter={(v: number | string, name) => [fmtBRL(Number(v)), name === "realized" ? "Resultado" : "Previsto"]}
                  labelFormatter={(d) => `Dia ${d}`}
                />
                <Area type="monotone" dataKey="realized" stroke="#0f172a" strokeWidth={2} fill="url(#realizedFill)" connectNulls={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="projected" stroke="#64748b" strokeWidth={2} strokeDasharray="5 4" dot={false} connectNulls={false} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          {(flow.upcomingOut > 0 || flow.upcomingIn > 0) && (
            <p className="mt-2 text-xs text-slate-500">
              Até o fim do mês ainda {flow.upcomingOut > 0 && <>saem {fmtBRL(flow.upcomingOut)}</>}
              {flow.upcomingOut > 0 && flow.upcomingIn > 0 && " e "}
              {flow.upcomingIn > 0 && <>entram {fmtBRL(flow.upcomingIn)}</>}, se nada mudar.
            </p>
          )}
        </Card>

        {/* Pix */}
        <Card className="lg:col-span-2">
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <Zap className="h-4 w-4 text-teal-500" /> Pix do mês
          </h2>
          <p className="text-xs text-slate-500">Sem contar transferências entre suas contas.</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-emerald-50 p-3">
              <p className="flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                <ArrowDownLeft className="h-3.5 w-3.5" /> Recebido
              </p>
              <p className="mt-0.5 text-lg font-semibold tabular-nums text-emerald-700">{fmtBRL(pix.received)}</p>
              <p className="text-[11px] text-emerald-700/70">{pix.receivedCount} Pix</p>
            </div>
            <div className="rounded-xl bg-rose-50 p-3">
              <p className="flex items-center gap-1 text-[11px] font-medium text-rose-700">
                <ArrowUpRight className="h-3.5 w-3.5" /> Enviado
              </p>
              <p className="mt-0.5 text-lg font-semibold tabular-nums text-rose-700">{fmtBRL(pix.sent)}</p>
              <p className="text-[11px] text-rose-700/70">{pix.sentCount} Pix</p>
            </div>
          </div>
          {pix.topSent.length > 0 && (
            <>
              <p className="mt-4 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Para quem mais foi</p>
              <ul className="mt-1 divide-y divide-slate-100">
                {pix.topSent.slice(0, 4).map((c) => (
                  <li key={c.name} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <span className="min-w-0 truncate text-slate-700">
                      {c.name}
                      {c.count > 1 && <span className="ml-1 text-xs text-slate-400">· {c.count}x</span>}
                    </span>
                    <span className="shrink-0 tabular-nums text-slate-900">{fmtBRL(c.total)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {pix.rows.length === 0 && <p className="mt-3 text-sm text-slate-500">Nenhum Pix neste mês.</p>}
        </Card>
      </div>

      {reviewCount > 0 && (
        <Link to="/extrato" search={{ conta: undefined }} className="block">
          <Card className="flex items-center gap-3 border-amber-200 bg-amber-50/70">
            <AlertCircle className="h-5 w-5 shrink-0 text-amber-600" />
            <p className="flex-1 text-sm text-amber-900">
              <strong>{reviewCount}</strong> lançamentos deste mês ainda precisam de categoria.
            </p>
            <ChevronRight className="h-4 w-4 text-amber-700" />
          </Card>
        </Link>
      )}
    </div>
  );
}

function BrandDot({ brand }: { brand: BankBrand }) {
  return (
    <span
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white ring-2 ring-white/20"
      style={{ background: brand.color }}
      aria-hidden
    >
      {brand.initials}
    </span>
  );
}

function Stat({ label, value, tone, strong }: { label: string; value: number; tone?: "in" | "out"; strong?: boolean }) {
  return (
    <div className={cn("rounded-xl p-2.5", strong ? "bg-slate-900 text-white" : "bg-slate-50")}>
      <p className={cn("text-[11px]", strong ? "text-slate-300" : "text-slate-500")}>{label}</p>
      <p
        className={cn(
          "text-sm font-semibold tabular-nums sm:text-base",
          tone === "in" && "text-emerald-600",
          tone === "out" && "text-rose-600",
        )}
      >
        {fmtBRL(value)}
      </p>
    </div>
  );
}
