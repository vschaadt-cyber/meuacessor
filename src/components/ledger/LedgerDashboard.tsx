import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { AlertCircle, ArrowDownRight, ArrowUpRight, CreditCard, Wallet } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  ComposedChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, Money, SectionTitle } from "./Money";
import { MonthPicker } from "./MonthPicker";
import { BillList, DetailSheet, EntryList } from "./DetailPanel";
import { availableMonths, currentMonth, useLedger, shortMonthLabel, monthLabel } from "@/hooks/useLedger";
import { billsByMonth, billsOfMonth, cashSeries, computeCash, displayAccountName, openBillsOfMonth, sumBills } from "@/core/ledger/cash";
import { accountCashBalance } from "@/core/ledger/sweep";
import { ENTITIES } from "@/core/entities";
import { EntityFilter, type EntityValue } from "./EntityFilter";
import { useCategories } from "@/hooks/useCategories";
import { categoryIcon } from "@/core/ledger/categories";
import { computeSpending, todayISO } from "@/core/ledger/spending";
import { fmtBRL } from "@/core/format";
import type { EntityId } from "@/core/ledger/types";

type PanelId = "income" | "expense" | "bills" | "review" | "upcoming" | null;

export function LedgerDashboard() {
  const { data, isLoading } = useLedger();
  const { categories } = useCategories();
  const months = useMemo(() => availableMonths(data.entries), [data.entries]);
  const [month, setMonth] = useState(currentMonth());
  const [entity, setEntity] = useState<EntityValue>("pessoal");
  const [panel, setPanel] = useState<PanelId>(null);
  const today = todayISO();

  const accMap = useMemo(() => new Map(data.accounts.map((a) => [a.id, a])), [data.accounts]);

  // O filtro de entidade vale para todos os cards; o que ainda não aconteceu fica fora do realizado.
  const scoped = useMemo(
    () => data.entries.filter((e) => entity === "all" || e.entity === entity),
    [data.entries, entity],
  );
  const realized = useMemo(() => scoped.filter((e) => e.date <= today), [scoped, today]);
  const upcoming = useMemo(
    () => scoped.filter((e) => e.date > today && e.date.slice(0, 7) === month && (e.flow === "expense" || e.flow === "income")),
    [scoped, today, month],
  );
  const upcomingTotal = upcoming.reduce((s, e) => s + e.amount, 0);

  const totals = useMemo(() => computeCash(realized, data.accounts, month), [realized, data.accounts, month]);

  const spending = useMemo(
    () => computeSpending(data.entries, data.accounts, categories, month, entity, today),
    [data.entries, data.accounts, categories, month, entity, today],
  );

  const cash = useMemo(
    () => data.accounts.filter((a) => a.kind === "bank" && a.origin === "pluggy").reduce((s, a) => s + accountCashBalance(a), 0),
    [data.accounts],
  );

  const monthBills = useMemo(() => billsOfMonth(data.bills, month), [data.bills, month]);
  const monthOpenBills = useMemo(() => openBillsOfMonth(data.bills, month), [data.bills, month]);
  const openSum = sumBills(monthOpenBills);
  const billsSum = sumBills(monthBills);
  const paidSum = billsSum - openSum;

  const lastMonths = useMemo(() => {
    const [y, m] = month.split("-").map(Number);
    return Array.from({ length: 6 }, (_, i) => {
      const d = new Date(y, (m ?? 1) - 1 - (5 - i), 1);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    });
  }, [month]);

  const series = useMemo(
    () =>
      cashSeries(data.entries, data.accounts, lastMonths).map((s) => ({
        ...s,
        label: shortMonthLabel(s.month),
      })),
    [data.entries, data.accounts, lastMonths],
  );

  const billSeries = useMemo(
    () => billsByMonth(data.bills, lastMonths).map((b) => ({ ...b, label: shortMonthLabel(b.month) })),
    [data.bills, lastMonths],
  );

  if (isLoading) return <p className="text-sm text-slate-500">Carregando seus dados…</p>;

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold tracking-tight text-slate-900">Como está sua vida financeira hoje</h2>
        <div className="flex flex-wrap items-center gap-2">
          <EntityFilter value={entity} onChange={setEntity} />
          <MonthPicker months={months} value={month} onChange={setMonth} />
        </div>
      </div>

      {/* Dinheiro */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
        <Card>
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <Wallet className="h-4 w-4" /> Dinheiro nas contas
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">{fmtBRL(cash)}</p>
          <p className="text-xs text-slate-500">saldo atual das contas conectadas</p>
          <Link to="/saldos" className="mt-1 inline-block text-xs text-slate-500 underline-offset-2 hover:underline">
            ver contas
          </Link>
        </Card>
        <button type="button" onClick={() => setPanel("bills")} className="text-left">
          <Card className="h-full transition hover:border-slate-300">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <CreditCard className="h-4 w-4" /> Faturas a pagar no mês
            </div>
            <p className="mt-2 text-2xl font-bold text-rose-600">{fmtBRL(openSum)}</p>
            <p className="mt-1 text-xs text-slate-500">
              {monthOpenBills.length} em aberto vencendo em {monthLabel(month)}
            </p>
          </Card>
        </button>
        <button type="button" onClick={() => setPanel("bills")} className="text-left">
          <Card className="h-full transition hover:border-slate-300">
            <div className="text-xs font-medium text-slate-500">Faturas do mês (total)</div>
            <p className="mt-2 text-2xl font-bold text-slate-900">{fmtBRL(billsSum)}</p>
            <p className="mt-1 text-xs text-slate-500">
              {fmtBRL(paidSum)} já pagas · {fmtBRL(openSum)} em aberto
            </p>
          </Card>
        </button>
      </div>

      {/* Mês (caixa) */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
        <button type="button" onClick={() => setPanel("income")} className="text-left">
          <Card className="h-full transition hover:border-slate-300">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <ArrowUpRight className="h-4 w-4 text-emerald-500" /> Entrou no mês
            </div>
            <p className="mt-2 text-xl font-bold text-emerald-600">{fmtBRL(totals.income)}</p>
            <p className="mt-1 text-xs text-slate-500">{totals.incomeRows.length} créditos nas contas</p>
          </Card>
        </button>
        <button type="button" onClick={() => setPanel("expense")} className="text-left">
          <Card className="h-full transition hover:border-slate-300">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <ArrowDownRight className="h-4 w-4 text-rose-500" /> Saiu no mês
            </div>
            <p className="mt-2 text-xl font-bold text-rose-600">{fmtBRL(totals.expense)}</p>
            <p className="mt-1 text-xs text-slate-500">{totals.expenseRows.length} pagamentos pelas contas</p>
          </Card>
        </button>
        <Card>
          <div className="text-xs font-medium text-slate-500">Sobrou no mês</div>
          <Money value={totals.net} signed className="mt-2 block text-xl font-bold" />
          <p className="mt-1 text-xs text-slate-500">entradas menos saídas do mês</p>
        </Card>
      </div>

      <p className="text-xs text-slate-500">
        Compras no cartão não entram em “Saiu no mês”: elas aparecem na fatura e viram saída no dia em que a fatura é paga.
        Transferências entre suas contas ({totals.transferRows.length}) e aplicações/resgates ({totals.investmentRows.length}) ficam
        fora do resultado.
      </p>

      {upcoming.length > 0 && (
        <button type="button" onClick={() => setPanel("upcoming")} className="block w-full text-left">
          <Card className="flex items-center justify-between gap-3 border-dashed">
            <p className="text-sm text-slate-600">
              <strong>{upcoming.length}</strong> lançamentos previstos para os próximos dias deste mês (fora dos totais acima)
            </p>
            <Money value={upcomingTotal} signed className="shrink-0 text-sm font-semibold" />
          </Card>
        </button>
      )}

      {totals.reviewRows.length > 0 && (
        <button type="button" onClick={() => setPanel("review")} className="block w-full text-left">
          <Card className="flex items-center gap-3 border-amber-200 bg-amber-50/70">
            <AlertCircle className="h-5 w-5 shrink-0 text-amber-600" />
            <p className="text-sm text-amber-900">
              <strong>{totals.reviewRows.length}</strong> lançamentos ainda precisam ser classificados.
            </p>
          </Card>
        </button>
      )}

      {/* Para onde foi o dinheiro (consumo, não caixa) */}
      <Card>
        <SectionTitle
          title="Para onde foi seu dinheiro"
          hint={`${fmtBRL(spending.total)} consumidos no mês, incluindo compras no cartão`}
        />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Por conta</p>
            {(Object.keys(ENTITIES) as EntityId[]).map((id) => {
              const v = totals.byEntity[id] ?? 0;
              const p = totals.expense > 0 ? (v / totals.expense) * 100 : 0;
              return (
                <div key={id}>
                  <div className="flex items-baseline justify-between text-sm">
                    <span className="font-medium text-slate-700">{ENTITIES[id].label}</span>
                    <span className="tabular-nums text-slate-900">{fmtBRL(v)}</span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-slate-100">
                    <div className={`h-2 rounded-full ${ENTITIES[id].dot}`} style={{ width: `${p}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Por tipo de gasto</p>
            {spending.byCategory.slice(0, 6).map((c) => {
              const Icon = categoryIcon(c.icon);
              const p = spending.total > 0 ? (c.total / spending.total) * 100 : 0;
              return (
                <div key={c.slug}>
                  <div className="flex items-baseline justify-between text-sm">
                    <span className="flex items-center gap-1.5 font-medium text-slate-700">
                      <Icon className="h-3.5 w-3.5" style={{ color: c.color }} />
                      {c.label}
                    </span>
                    <span className="tabular-nums text-slate-900">
                      {fmtBRL(c.total)} <span className="text-xs text-slate-400">{p.toFixed(0)}%</span>
                    </span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-slate-100">
                    <div className="h-2 rounded-full" style={{ width: `${p}%`, background: c.color }} />
                  </div>
                </div>
              );
            })}
            {spending.byCategory.length === 0 && <p className="text-sm text-slate-500">Nenhum gasto neste mês.</p>}
            <Link
              to="/gastos"
              className="inline-block pt-1 text-xs font-medium text-slate-600 underline underline-offset-2 hover:text-slate-900"
            >
              ver análise completa
            </Link>
          </div>
        </div>
      </Card>

      {/* Evolução de caixa */}
      <Card>
        <SectionTitle title="Mês a mês (dinheiro das contas)" hint="entradas, saídas e o que sobrou" />
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={series} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={12} />
              <YAxis
                tickFormatter={(v: number) => `${Math.round(v / 1000)}k`}
                tickLine={false}
                axisLine={false}
                fontSize={12}
                width={40}
              />
              <Tooltip formatter={(v: number | string) => fmtBRL(Number(v))} labelFormatter={(l) => String(l)} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="income" name="Entrou" fill="#34d399" radius={[4, 4, 0, 0]} />
              <Bar dataKey="expense" name="Saiu" fill="#fb7185" radius={[4, 4, 0, 0]} />
              <Line type="monotone" dataKey="net" name="Sobrou" stroke="#0f172a" strokeWidth={2} dot={{ r: 3 }} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </Card>

      {/* Faturas por vencimento */}
      <Card>
        <SectionTitle title="Faturas de cartão por vencimento" hint="acompanhamento da dívida, fora do caixa" />
        <div className="h-48 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={billSeries} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={12} />
              <YAxis
                tickFormatter={(v: number) => `${Math.round(v / 1000)}k`}
                tickLine={false}
                axisLine={false}
                fontSize={12}
                width={40}
              />
              <Tooltip formatter={(v: number | string) => fmtBRL(Number(v))} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="paid" name="Pagas" stackId="b" fill="#94a3b8" radius={[0, 0, 0, 0]} />
              <Bar dataKey="open" name="Em aberto" stackId="b" fill="#f59e0b" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      {/* Painéis */}
      <DetailSheet
        open={panel === "upcoming"}
        onClose={() => setPanel(null)}
        title="Previstos no mês"
        subtitle={`Lançamentos com data futura em ${monthLabel(month)} — ainda não entraram nos totais`}
        total={upcomingTotal}
        count={upcoming.length}
      >
        <EntryList rows={upcoming} accounts={accMap} />
      </DetailSheet>

      <DetailSheet
        open={panel === "income"}
        onClose={() => setPanel(null)}
        title="Entrou no mês"
        subtitle={`Créditos recebidos nas contas em ${monthLabel(month)}`}
        total={totals.income}
        count={totals.incomeRows.length}
      >
        <EntryList rows={totals.incomeRows} accounts={accMap} />
      </DetailSheet>

      <DetailSheet
        open={panel === "expense"}
        onClose={() => setPanel(null)}
        title="Saiu no mês"
        subtitle={`Pagamentos debitados das contas em ${monthLabel(month)} (inclui faturas pagas, não as compras do cartão)`}
        total={totals.expense}
        count={totals.expenseRows.length}
      >
        <EntryList rows={totals.expenseRows} accounts={accMap} />
      </DetailSheet>

      <DetailSheet
        open={panel === "review"}
        onClose={() => setPanel(null)}
        title="Precisam de classificação"
        subtitle={`Lançamentos de ${monthLabel(month)} ainda sem categoria confirmada`}
        total={totals.reviewRows.reduce((s, e) => s + e.amount, 0)}
        count={totals.reviewRows.length}
      >
        <EntryList rows={totals.reviewRows} accounts={accMap} />
      </DetailSheet>

      <DetailSheet
        open={panel === "bills"}
        onClose={() => setPanel(null)}
        title="Faturas de cartão"
        subtitle={`Vencimentos de ${monthLabel(month)} · ${fmtBRL(openSum)} em aberto e ${fmtBRL(paidSum)} já pagas`}
        total={billsSum}
        count={monthBills.length}
      >
        <BillList bills={monthBills} accounts={accMap} entries={data.entries} />
        {monthBills.length > 0 && (
          <p className="mt-3 text-xs text-slate-500">
            Cartões: {[...new Set(monthBills.map((b) => displayAccountName(accMap.get(b.account_id)?.name)))].join(", ")}
          </p>
        )}
      </DetailSheet>
    </div>
  );
}
