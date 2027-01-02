import { useMemo, useState, type ReactNode } from "react";
import { Link, useRouteContext } from "@tanstack/react-router";
import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  ConciergeBell,
  CreditCard,
  ReceiptText,
  RefreshCw,
  Tags,
  Target,
  X,
  Zap,
} from "lucide-react";
import { Area, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { Card } from "./Money";
import { Button } from "@/components/ui/button";
import { Ceilings, SavingsCard, SyncWarning } from "@/components/budget/BudgetPanel";
import { SaveDialog } from "@/components/budget/SaveDialog";
import { LoadError } from "@/components/budget/shared";
import { Block } from "@/components/dashboard/Block";
import { TodayCard } from "@/components/secretary/TodayCard";
import { EntityFilter, type EntityValue } from "./EntityFilter";
import { currentMonth, monthOf, useLedger } from "@/hooks/useLedger";
import { useBudgetMutations, useBudgetOverview } from "@/hooks/useBudget";
import { useReviewGroups } from "@/hooks/useFinanceHelper";
import { useLifeItems } from "@/hooks/useSecretary";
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
  type CardSummary,
  type UpcomingItem,
} from "@/core/ledger/home";
import type { BudgetNotice, BudgetSummary } from "@/core/budget/types";
import { getMonthBills, setBillPaid, setRecurringPaid, type MonthBill } from "@/functions/recurring.functions";
import { syncBank } from "@/functions/bank.functions";
import { cn } from "@/lib/utils";

const MONTHS_SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** "2026-12-10" -> "10 dez" sem passar por fuso horário. */
function shortDate(iso: string) {
  const [, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS_SHORT[(m ?? 1) - 1]}`;
}

function dueText(iso: string, today: string) {
  if (iso < today) return `Venceu em ${shortDate(iso)}`;
  if (iso === today) return "Vence hoje";
  if (iso === addDays(today, 1)) return "Vence amanhã";
  return `Vence em ${shortDate(iso)}`;
}

function nextMonth(month: string) {
  const [y, m] = month.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

/** "hoje às 06:12" ou "em 30/12 às 06:12". */
function whenText(at: string, today: string) {
  const d = new Date(at);
  const time = d.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
  const day = d.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  return day === today ? `hoje às ${time}` : `em ${day.slice(8, 10)}/${day.slice(5, 7)} às ${time}`;
}

function greeting() {
  const h = new Date().getHours();
  return h < 5 || h >= 18 ? "Boa noite" : h < 12 ? "Bom dia" : "Boa tarde";
}

/**
 * Início: quanto dá para gastar, o que pede uma ação e onde está o dinheiro.
 * Novidade de outra área entra como componente próprio, junto de <TodayCard /> (secretária).
 */
export function HomePage() {
  const { data, isLoading, isError, refetch } = useLedger();
  const budget = useBudgetOverview();
  const [saving, setSaving] = useState(false);
  const today = todayISO();
  const month = currentMonth();
  const qc = useQueryClient();

  const fetchBills = useServerFn(getMonthBills);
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
  const cards = useMemo(
    () => cardSummaries(data.accounts, data.bills, data.entries, today),
    [data.accounts, data.bills, data.entries, today],
  );
  const cardsOpen = cards.reduce((s, c) => s + (c.monthBill ?? 0), 0);

  const upcoming = useMemo(
    () => upcomingItems(monthBills, data.entries, data.accounts, cards, today, addDays(today, 45)),
    [monthBills, data.entries, data.accounts, cards, today],
  );
  const reviewCount = useMemo(
    () => data.entries.filter((e) => e.status === "review" && monthOf(e) === month).length,
    [data.entries, month],
  );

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

  const overview = budget.data;
  const failed = isError || budget.isError || billQueries.some((q) => q.isError);
  const loadingBills = billQueries.some((q) => q.isLoading);

  return (
    <div className="space-y-6">
      <Hero
        summary={overview?.summary}
        cash={isLoading ? null : cash}
        cardsOpen={isLoading ? null : cardsOpen}
        today={today}
        updatedAt={data.lastSync ? whenText(data.lastSync, today) : null}
        syncing={sync.isPending}
        onSync={() => sync.mutate()}
      />

      {failed && (
        <LoadError
          text="Não consegui carregar tudo. Os números podem estar incompletos."
          onRetry={() => {
            void refetch();
            void budget.refetch();
            billQueries.forEach((q) => void q.refetch());
          }}
        />
      )}
      {overview && !overview.notices.some((n) => n.kind === "sync_failed") && <SyncWarning sync={overview.sync} />}

      <Shortcuts />

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <TodayCard />
          <ToDo
            loading={isLoading || budget.isLoading || loadingBills}
            notices={overview?.notices ?? []}
            overdue={monthBills.filter((b) => !b.paid && b.due_date && b.due_date < today)}
            upcoming={upcoming}
            reviewCount={reviewCount}
            month={month}
            today={today}
            onSave={() => setSaving(true)}
          />
        </div>

        <div className="space-y-6">
          {cards.length > 0 && (
            <Block title="Cartões" to="/cartoes" action="Ver faturas">
              {cards.map((c) => (
                <CardRow key={c.account.id} card={c} />
              ))}
            </Block>
          )}
          {!isLoading && (
            <Block title="Contas bancárias" to="/saldos" action="Ver saldos">
              {banks.map((b) => (
                <li key={b.brand.key}>
                  <Link
                    to="/extrato"
                    search={{ conta: b.accountIds.length === 1 ? b.accountIds[0] : undefined }}
                    className="flex min-h-14 items-center gap-3 px-4 py-2"
                  >
                    <BrandDot brand={b.brand} />
                    <span className="min-w-0 flex-1 truncate text-base text-slate-900">{b.brand.name}</span>
                    <span className="figure text-base font-semibold text-slate-900">{fmtBRL(b.balance)}</span>
                  </Link>
                </li>
              ))}
              {banks.length === 0 && (
                <li className="p-4 text-sm text-slate-600">
                  Nenhum banco conectado.{" "}
                  <Link to="/importar" className="font-medium text-slate-900 underline">
                    Conectar um banco
                  </Link>
                </li>
              )}
            </Block>
          )}
        </div>
      </div>

      {overview && (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          <SavingsCard overview={overview} onSave={() => setSaving(true)} />
          <Ceilings categories={overview.categories} />
        </div>
      )}

      {!isLoading && <MonthDetails month={month} today={today} upcoming={upcoming} />}

      {saving && overview && (
        <SaveDialog
          suggested={overview.savings.toSaveNow || overview.savings.remaining}
          onClose={() => setSaving(false)}
        />
      )}
    </div>
  );
}

/** Topo do Início: o número que responde "posso gastar?" e a régua do mês. */
function Hero({
  summary: s,
  cash,
  cardsOpen,
  today,
  updatedAt,
  syncing,
  onSync,
}: {
  summary?: BudgetSummary;
  cash: number | null;
  cardsOpen: number | null;
  today: string;
  updatedAt: string | null;
  syncing: boolean;
  onSync: () => void;
}) {
  const { user } = useRouteContext({ from: "/_authenticated" });
  const name = user.name?.trim().split(/\s+/)[0];
  const day = Number(today.slice(8, 10));
  const daysInMonth = new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0).getDate();
  const pace = (day / daysInMonth) * 100;
  const date = new Date(`${today}T12:00:00`).toLocaleDateString("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  return (
    <section className="-mx-4 -mt-4 bg-slate-900 px-5 pb-5 pt-[calc(env(safe-area-inset-top)+1rem)] text-white sm:mx-0 sm:mt-0 sm:rounded-3xl sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-base">
          <span className="font-semibold">
            {greeting()}
            {name ? `, ${name}` : ""}
          </span>
          <span className="block text-sm text-slate-300">{date}</span>
          {updatedAt && <span className="block text-sm text-slate-300">Bancos atualizados {updatedAt}</span>}
        </p>
        <button
          type="button"
          onClick={onSync}
          disabled={syncing}
          className="-mr-2 inline-flex h-11 shrink-0 items-center gap-2 rounded-full px-3 text-sm font-medium text-slate-200 disabled:opacity-60"
        >
          <RefreshCw className={cn("h-4 w-4", syncing && "animate-spin")} />
          {syncing ? "Atualizando" : "Atualizar"}
        </button>
      </div>

      <p className="mt-5 text-base text-slate-200">Você pode gastar por dia</p>
      <p className="figure text-5xl font-bold">{s ? fmtBRL(s.perDay) : "…"}</p>

      {s && (
        <Link to="/metas" className="mt-4 block" aria-label="Ver limite e metas">
          <div className="relative py-1.5">
            <div className="h-2.5 overflow-hidden rounded-full bg-white/15">
              <div
                className={cn(
                  "h-full rounded-full",
                  s.usedPct > 100 ? "bg-rose-400" : s.usedPct > pace ? "bg-amber-300" : "bg-emerald-300",
                )}
                style={{ width: `${Math.min(100, Math.max(1.5, s.usedPct))}%` }}
              />
            </div>
            <span
              aria-hidden
              className="absolute inset-y-0 w-0.5 rounded-full bg-white"
              style={{ left: `calc(${Math.min(99.5, pace)}% - 1px)` }}
            />
          </div>
          <p className="mt-1 text-sm leading-snug text-slate-200">
            Gasto pessoal: {fmtBRL(s.spent)} de {fmtBRL(s.limit)}.{" "}
            {s.available < 0
              ? `Com o que ainda vence, passa ${fmtBRL(-s.available)} do limite.`
              : s.forecastOverLimit > 0
                ? `Nesse ritmo, passa ${fmtBRL(s.forecastOverLimit)} do limite.`
                : `${s.committed > 0 ? `Já separei ${fmtBRL(s.committed)} para o que ainda vence. ` : ""}${s.daysLeft === 1 ? "Último dia do mês." : `Faltam ${s.daysLeft} dias.`}`}
          </p>
        </Link>
      )}

      <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-white/15 pt-4">
        <div>
          <dt className="text-sm text-slate-300">Nas contas</dt>
          <dd className="figure text-xl font-semibold">{cash == null ? "…" : fmtBRL(cash)}</dd>
        </div>
        <div>
          <dt className="text-sm text-slate-300">Próximas faturas</dt>
          <dd className="figure text-xl font-semibold">{cardsOpen == null ? "…" : fmtBRL(cardsOpen)}</dd>
        </div>
      </dl>
    </section>
  );
}

function Shortcuts() {
  const items = [
    { to: "/notas", label: "Notinhas", icon: ReceiptText },
    { to: "/secretaria", label: "Secretária", icon: ConciergeBell },
    { to: "/cartoes", label: "Cartões", icon: CreditCard },
    { to: "/metas", label: "Metas", icon: Target },
  ] as const;
  return (
    <nav aria-label="Atalhos" className="grid grid-cols-4">
      {items.map(({ to, label, icon: Icon }) => (
        <Link key={to} to={to} className="flex flex-col items-center gap-1.5 text-sm font-medium text-slate-800">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-slate-800">
            <Icon className="h-6 w-6" />
          </span>
          {label}
        </Link>
      ))}
    </nav>
  );
}

/** Tudo o que espera uma ação do dono, em uma lista só: avisos, contas e lançamentos a conferir. */
function ToDo({
  loading,
  notices: allNotices,
  overdue,
  upcoming,
  reviewCount,
  month,
  today,
  onSave,
}: {
  loading: boolean;
  notices: BudgetNotice[];
  overdue: MonthBill[];
  upcoming: UpcomingItem[];
  reviewCount: number;
  month: string;
  today: string;
  onSave: () => void;
}) {
  const qc = useQueryClient();
  const billPaidFn = useServerFn(setBillPaid);
  const recPaidFn = useServerFn(setRecurringPaid);
  const [all, setAll] = useState(false);
  const review = useReviewGroups();
  // O lembrete de hoje já está em "Seu dia": não repete como aviso.
  const life = useLifeItems().data ?? [];
  const notices = allNotices.filter((n) => !life.some((i) => n.dedupe_key === `reminder:${i.id}`));
  const toSort = (review.data ?? []).reduce((n, g) => n + g.count, 0);

  const pay = useMutation({
    mutationFn: ({ kind, refId, date, paid }: { kind: string; refId: string; date: string; paid: boolean }) =>
      kind === "fatura"
        ? billPaidFn({ data: { id: refId, paid } })
        : recPaidFn({ data: { recurring_id: refId, month: date.slice(0, 7), paid } }),
    onSuccess: (_r, v) => {
      if (v.paid)
        toast.success("Marcada como paga.", {
          action: { label: "Desfazer", onClick: () => pay.mutate({ ...v, paid: false }) },
        });
      qc.invalidateQueries({ queryKey: ["budget"] });
      qc.invalidateQueries({ queryKey: ["month-bills"] });
      qc.invalidateQueries({ queryKey: ["ledger"] });
    },
    onError: () => toast.error("Não consegui salvar. Tente de novo."),
  });

  const week = upcoming.filter((u) => u.date <= addDays(today, 7) && u.amount < 0);
  const later = upcoming.find((u) => u.date > addDays(today, 7) && u.amount < 0);
  const bills = [
    ...overdue.map((b) => ({
      date: b.due_date as string,
      description: b.description,
      amount: b.amount,
      kind: b.kind as string,
      refId: b.ref_id,
    })),
    ...week.map((u) => ({ ...u, amount: -u.amount, kind: u.kind as string })),
  ];
  // Só as contas têm limite: aviso nunca fica escondido atrás de "Mostrar mais".
  const LIMIT = 5;
  const shownBills = all ? bills : bills.slice(0, LIMIT);
  const nothing = bills.length + notices.length + toSort + reviewCount === 0;
  const isUrgent = (n: BudgetNotice) => n.kind === "sync_failed" || n.kind === "cash_gap";
  const urgent = notices.filter(isUrgent);
  const others = notices.filter((n) => !isUrgent(n));
  const rows: ReactNode[] = [
    ...urgent.map((n) => <NoticeRow key={n.id} notice={n} onSave={onSave} />),
    ...shownBills.map((b) => (
      <li key={`${b.kind}:${b.refId}:${b.date}`} className="flex min-h-16 items-center gap-3 py-2 pl-4 pr-2">
        <Link to="/contas" className="min-w-0 flex-1">
          <span className="line-clamp-2 text-base leading-snug text-slate-900">{b.description}</span>
          <span className={cn("block text-sm", b.date <= today ? "font-medium text-rose-700" : "text-slate-500")}>
            {dueText(b.date, today)}
          </span>
        </Link>
        <span className="figure shrink-0 text-base font-semibold text-slate-900">{fmtBRL(b.amount)}</span>
        {b.kind !== "previsto" && !b.refId.startsWith("open:") ? (
          <Button
            variant="outline"
            disabled={pay.isPending}
            onClick={() => pay.mutate({ kind: b.kind, refId: b.refId, date: b.date, paid: true })}
            aria-label={`Marcar ${b.description} como paga`}
            className="h-11 shrink-0 rounded-full px-3 sm:px-3.5"
          >
            Paguei
          </Button>
        ) : (
          <span className="w-2" />
        )}
      </li>
    )),
    ...(bills.length > LIMIT
      ? [
          <li key="more">
            <button
              type="button"
              onClick={() => setAll(!all)}
              className="min-h-12 w-full px-4 text-left text-sm font-medium text-slate-700"
            >
              {all
                ? "Mostrar menos contas"
                : bills.length - LIMIT === 1
                  ? "Mostrar mais 1 conta"
                  : `Mostrar mais ${bills.length - LIMIT} contas`}
            </button>
          </li>,
        ]
      : []),
    ...others.map((n) => <NoticeRow key={n.id} notice={n} onSave={onSave} />),
    ...(toSort > 0
      ? [
          <li key="sort">
            <Link to="/arrumar" className="flex min-h-16 items-center gap-3 px-4 py-2">
              <Tags className="h-5 w-5 shrink-0 text-slate-500" />
              <span className="min-w-0 flex-1 text-base text-slate-900">
                {toSort === 1 ? "1 gasto para arrumar" : `${toSort} gastos para arrumar`}
              </span>
              <ChevronRight className="h-4 w-4 text-slate-400" />
            </Link>
          </li>,
        ]
      : []),
    // Empresas e entradas não passam por "Arrumar gastos": só aparecem quando ele está em dia.
    ...(toSort === 0 && reviewCount > 0
      ? [
          <li key="review">
            <Link
              to="/extrato"
              search={{ ver: "revisar", mes: month }}
              className="flex min-h-16 items-center gap-3 px-4 py-2"
            >
              <Tags className="h-5 w-5 shrink-0 text-slate-500" />
              <span className="min-w-0 flex-1 text-base text-slate-900">
                {reviewCount === 1 ? "1 lançamento para conferir" : `${reviewCount} lançamentos para conferir`}
              </span>
              <ChevronRight className="h-4 w-4 text-slate-400" />
            </Link>
          </li>,
        ]
      : []),
  ];

  return (
    <Block title="Para resolver" to="/contas" action="Contas do mês">
      {loading && <li className="p-4 text-sm text-slate-500">Carregando…</li>}
      {!loading && nothing && (
        <li className="p-4 text-base text-slate-700">
          Nada pendente nesta semana.
          {later && ` Depois vem ${later.description}, ${fmtBRL(-later.amount)}, em ${shortDate(later.date)}.`}
        </li>
      )}
      {!loading && rows}
    </Block>
  );
}

function NoticeRow({ notice: n, onSave }: { notice: BudgetNotice; onSave: () => void }) {
  const { dismissNotice, sync } = useBudgetMutations();
  const action = "h-10 rounded-full px-4";
  return (
    <li className="flex items-start gap-2 py-3 pl-4 pr-1">
      <div className="min-w-0 flex-1">
        <p className="text-base text-slate-900">{n.title}</p>
        {n.body && <p className="text-sm leading-snug text-slate-600">{n.body}</p>}
        <div className="mt-2 empty:hidden">
          {n.kind === "save_goal" && (
            <Button className={action} onClick={onSave}>
              Já guardei
            </Button>
          )}
          {n.kind === "month_close" && (
            <Button asChild variant="outline" className={action}>
              <Link to="/fechamento" search={{ mes: n.dedupe_key.slice("close:".length) }}>
                Ver fechamento
              </Link>
            </Button>
          )}
          {n.kind === "cash_gap" && (
            <Button asChild variant="outline" className={action}>
              <Link to="/contas">Ver contas</Link>
            </Button>
          )}
          {n.kind === "google_failed" && (
            <Button asChild variant="outline" className={action}>
              <Link to="/conta">Abrir Minha conta</Link>
            </Button>
          )}
          {n.kind === "sync_failed" && (
            <Button variant="outline" className={action} disabled={sync.isPending} onClick={() => sync.mutate()}>
              {sync.isPending ? "Atualizando…" : "Tentar de novo"}
            </Button>
          )}
        </div>
      </div>
      <button
        type="button"
        onClick={() => dismissNotice.mutate(n.id)}
        disabled={dismissNotice.isPending}
        aria-label={`Dispensar aviso: ${n.title}`}
        className="-mt-2 flex h-11 w-11 shrink-0 items-center justify-center text-slate-500"
      >
        <X className="h-5 w-5" />
      </button>
    </li>
  );
}

function CardRow({ card: c }: { card: CardSummary }) {
  const closing = c.closedUnpaid && c.closedUnpaid.due_date !== c.nextDue ? c.closedUnpaid : null;
  return (
    <li>
      <Link to="/cartoes" className="flex items-start gap-3 px-4 py-3">
        <BrandDot brand={c.brand} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className="truncate text-base text-slate-900">{c.brand.name}</span>
            {c.monthBill != null ? (
              <span className="figure shrink-0 text-base font-semibold text-slate-900">{fmtBRL(c.monthBill)}</span>
            ) : (
              <span className="shrink-0 text-sm text-slate-500">Sem fatura ainda</span>
            )}
          </span>
          <span className="flex items-baseline justify-between gap-2 text-sm text-slate-500">
            <span>{c.nextDue ? `Vence em ${shortDate(c.nextDue)}` : "Vencimento não informado"}</span>
            {c.monthBill != null && <span>{c.billClosed ? "fechada" : "parcial"}</span>}
          </span>
          {c.usedPct != null && (
            <>
              <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-slate-100">
                <span
                  className={cn("block h-full rounded-full", c.usedPct > 80 ? "bg-rose-500" : "bg-slate-600")}
                  style={{ width: `${Math.max(2, c.usedPct)}%` }}
                />
              </span>
              <span className="mt-1 block text-sm text-slate-500">{fmtBRL(c.available ?? 0)} livres no limite</span>
            </>
          )}
          {c.totalOwed > (c.monthBill ?? 0) + 0.01 && (
            <span className="block text-sm text-slate-500">Com parcelas futuras: {fmtBRL(c.totalOwed)}</span>
          )}
          {closing && (
            <span className="mt-1 block text-sm font-medium text-amber-800">
              Fatura fechada de {fmtBRL(Math.abs(closing.total))} vence em {shortDate(closing.due_date as string)}
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}

/** Fluxo e Pix do mês: fica fechado para o Início caber em poucas telas. */
function MonthDetails({ month, today, upcoming }: { month: string; today: string; upcoming: UpcomingItem[] }) {
  const [open, setOpen] = useState(false);
  return (
    <section>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-14 w-full items-center justify-between rounded-2xl bg-white px-4 text-left text-base font-medium text-slate-900"
      >
        Fluxo e Pix do mês
        <ChevronDown className={cn("h-5 w-5 text-slate-500 transition", open && "rotate-180")} />
      </button>
      {open && <MonthDetailsBody month={month} today={today} upcoming={upcoming} />}
    </section>
  );
}

function MonthDetailsBody({ month, today, upcoming }: { month: string; today: string; upcoming: UpcomingItem[] }) {
  const { data } = useLedger();
  const [entity, setEntity] = useState<EntityValue>("all");
  const pix = useMemo(
    () =>
      pixSummary(
        data.entries.filter((e) => entity === "all" || e.entity === entity),
        data.accounts,
        month,
        today,
      ),
    [data.entries, data.accounts, entity, month, today],
  );
  const flow = useMemo(
    () => monthFlow(data.entries, data.accounts, month, today, upcoming),
    [data.entries, data.accounts, month, today, upcoming],
  );
  return (
    <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-5">
      {/* Fluxo do mês */}
      <Card className="lg:col-span-3">
        <h2 className="text-base font-semibold text-slate-900">Fluxo do mês</h2>
        <p className="text-xs text-slate-500">
          Quanto entrou menos quanto saiu das contas, somado dia a dia. Tracejado é o previsto.
        </p>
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
                  <stop offset="0%" stopColor="#0d3540" stopOpacity={0.18} />
                  <stop offset="100%" stopColor="#0d3540" stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis dataKey="day" tickLine={false} axisLine={false} fontSize={11} interval={4} />
              <YAxis
                tickFormatter={(v: number) =>
                  Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : String(Math.round(v))
                }
                tickLine={false}
                axisLine={false}
                fontSize={11}
                width={36}
              />
              <ReferenceLine y={0} stroke="#d3dfe0" />
              <Tooltip
                formatter={(v: number | string, name) => [
                  fmtBRL(Number(v)),
                  name === "realized" ? "Resultado" : "Previsto",
                ]}
                labelFormatter={(d) => `Dia ${d}`}
              />
              <Area
                type="monotone"
                dataKey="realized"
                stroke="#0d3540"
                strokeWidth={2}
                fill="url(#realizedFill)"
                connectNulls={false}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="projected"
                stroke="#4d6a71"
                strokeWidth={2}
                strokeDasharray="5 4"
                dot={false}
                connectNulls={false}
                isAnimationActive={false}
              />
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
        <EntityFilter value={entity} onChange={setEntity} className="mt-3" />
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
