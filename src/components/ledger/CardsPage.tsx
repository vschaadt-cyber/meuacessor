import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { CreditCard } from "lucide-react";
import { Card } from "./Money";
import { availableMonths, currentMonth, monthOf, useLedger, useLedgerMutations } from "@/hooks/useLedger";
import { MonthPicker } from "./MonthPicker";
import { ENTITIES } from "@/core/entities";
import { useCategories } from "@/hooks/useCategories";
import { fmtBRL } from "@/core/format";
import { cardSummaries } from "@/core/ledger/home";
import { todayISO } from "@/core/ledger/spending";
import { billMonth, billsOfMonth, displayAccountName } from "@/core/ledger/cash";
import type { EntityId } from "@/core/ledger/types";

export function CardsPage() {
  const { data, isLoading } = useLedger();
  const { updateAccount } = useLedgerMutations();
  const { resolve } = useCategories();
  const months = useMemo(() => availableMonths(data.entries), [data.entries]);
  const [month, setMonth] = useState(currentMonth());
  const [open, setOpen] = useState<string | null>(null);

  const summaries = useMemo(
    () => new Map(cardSummaries(data.accounts, data.bills, data.entries, todayISO()).map((s) => [s.account.id, s])),
    [data.accounts, data.bills, data.entries],
  );

  const cards = data.accounts.filter((a) => a.kind === "card" && a.active);
  if (isLoading) return <p className="text-sm text-slate-500">Carregando seus cartões…</p>;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <p className="hidden text-sm text-slate-500 sm:block">Compra no cartão conta como gasto; o pagamento da fatura não conta de novo.</p>
        <MonthPicker months={months} value={month} onChange={setMonth} />
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {cards.map((c) => {
          const bills = data.bills
            .filter((b) => b.account_id === c.id && b.total > 0 && !b.superseded)
            .sort((a, b) => billMonth(a).localeCompare(billMonth(b)));
          const bill = billsOfMonth(bills, month)[0];
          const next = bills.filter((b) => billMonth(b) > month).slice(0, 3);
          // só compras: créditos de pagamento/estorno da fatura ficam de fora
          const entries = data.entries.filter(
            (e) => e.account_id === c.id && monthOf(e) === month && e.flow === "expense" && !e.superseded && e.amount < 0,
          );
          const spent = entries.reduce((s, e) => s + Math.abs(e.amount), 0);
          const byCat = [...entries.reduce((m, e) => m.set(e.category, (m.get(e.category) ?? 0) + Math.abs(e.amount)), new Map<string, number>())]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 4);
          const limit = c.credit_limit ?? 0;
          // Limite usado de hoje vem do banco quando disponível; o total de uma fatura
          // já paga não representa limite ocupado.
          const bankAvailable = c.available_limit ?? null;
          const usedNow = bankAvailable !== null && limit > 0 ? Math.max(0, limit - bankAvailable) : bill?.paid ? spent : bill?.total ?? spent;
          const available = bankAvailable !== null ? bankAvailable : limit > 0 ? Math.max(0, limit - usedNow) : null;
          const summary = summaries.get(c.id);
          // Fatura que ainda não fechou: soma parcial das compras dela, não o gasto do mês.
          const partial = !bill && summary?.nextDue?.slice(0, 7) === month ? summary.monthBill : null;
          const used = bill?.total ?? partial ?? spent;
          const isOpen = open === c.id;

          return (
            <Card key={c.id} className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <CreditCard className="h-4 w-4 shrink-0 text-slate-400" />
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-900">{displayAccountName(c.name)}</p>
                    <p className="text-xs text-slate-500">
                      {c.origin === "pluggy" ? "Conectado ao banco" : "Importado de arquivo"}
                    </p>
                  </div>
                </div>
                <select
                  value={c.default_entity}
                  onChange={(e) => updateAccount.mutate({ id: c.id, patch: { default_entity: e.target.value } })}
                  className="h-7 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-600"
                >
                  {(Object.keys(ENTITIES) as EntityId[]).map((id) => (
                    <option key={id} value={id}>
                      {ENTITIES[id].label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <p className="text-xs text-slate-500">Fatura que vence neste mês</p>
                <p className="text-2xl font-bold text-slate-900">{fmtBRL(used)}</p>
                {bill && (
                  <span
                    className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      bill.paid ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
                    }`}
                  >
                    {bill.paid ? `paga${bill.paid_at ? ` em ${new Date(`${bill.paid_at}T12:00:00`).toLocaleDateString("pt-BR")}` : ""}` : "em aberto"}
                  </span>
                )}
                {partial != null && (
                  <p className="text-xs text-slate-500">
                    parcial, o banco ainda não enviou a fatura fechada · vence em {new Date(`${summary?.nextDue}T12:00:00`).toLocaleDateString("pt-BR")}
                  </p>
                )}
                {bill?.due_date && (
                  <p className="text-xs text-slate-500">
                    vence em {new Date(`${bill.due_date}T12:00:00`).toLocaleDateString("pt-BR")}
                    {bill.closing_date
                      ? ` · fecha em ${new Date(`${bill.closing_date}T12:00:00`).toLocaleDateString("pt-BR")}`
                      : ""}
                  </p>
                )}
              </div>

              {limit > 0 && (
                <div>
                  <div className="flex justify-between text-xs text-slate-500">
                    <span>Limite usado hoje{bankAvailable !== null ? " (informado pelo banco)" : ""}</span>
                    <span>
                      {fmtBRL(usedNow)} de {fmtBRL(limit)}
                    </span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-slate-100">
                    <div
                      className="h-2 rounded-full bg-slate-800"
                      style={{ width: `${Math.min(100, (usedNow / limit) * 100)}%` }}
                    />
                  </div>
                  <p className="mt-1 text-xs text-emerald-700">Disponível: {fmtBRL(available ?? 0)}</p>
                </div>
              )}

              {byCat.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {byCat.map(([id, v]) => {
                    const view = resolve(id);
                    return (
                      <span
                        key={id}
                        className="rounded-full px-2 py-0.5 text-[11px]"
                        style={{ background: `${view.color}1a`, color: view.color }}
                      >
                        {view.label} {fmtBRL(v)}
                      </span>
                    );
                  })}
                </div>
              )}

              <div className="flex items-center justify-between border-t border-slate-100 pt-2 text-xs">
                <button onClick={() => setOpen(isOpen ? null : c.id)} className="font-medium text-slate-700 hover:underline">
                  {isOpen ? "esconder próximas faturas" : "próximas faturas"}
                </button>
                <Link to="/extrato" search={{ conta: c.id }} className="font-medium text-slate-700 hover:underline">
                  ver lançamentos
                </Link>
              </div>

              {isOpen && (
                <ul className="space-y-1 text-sm">
                  {next.length === 0 && <li className="text-slate-500">Nenhuma fatura futura registrada.</li>}
                  {next.map((b) => (
                    <li key={b.id} className="flex justify-between">
                      <span className="text-slate-600">
                        {billMonth(b)} {b.paid ? "· paga" : "· em aberto"}
                      </span>
                      <span className="tabular-nums text-slate-900">{fmtBRL(b.total)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          );
        })}
      </div>
    </div>
  );
}
