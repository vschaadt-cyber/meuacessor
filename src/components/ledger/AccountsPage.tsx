import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Landmark, RefreshCw } from "lucide-react";
import { Card, Money } from "./Money";
import { MonthPicker } from "./MonthPicker";
import { availableMonths, currentMonth, monthOf, useLedger, useLedgerMutations } from "@/hooks/useLedger";
import { ENTITIES } from "@/core/entities";
import { fmtBRL } from "@/core/format";
import { displayAccountName } from "@/core/ledger/cash";
import { accountCashBalance } from "@/core/ledger/sweep";
import type { EntityId } from "@/core/ledger/types";

export function AccountsPage() {
  const { data, isLoading } = useLedger();
  const { updateAccount } = useLedgerMutations();
  const months = useMemo(() => availableMonths(data.entries), [data.entries]);
  const [month, setMonth] = useState(currentMonth());

  const allBanks = data.accounts.filter((a) => a.kind === "bank" && a.active);
  const banks = allBanks.filter((a) => a.origin === "pluggy");
  const others = allBanks.filter((a) => a.origin !== "pluggy");
  const total = banks.reduce((s, a) => s + accountCashBalance(a), 0);

  const stats = useMemo(() => {
    const m = new Map<string, { in: number; out: number; transfers: number; count: number }>();
    for (const e of data.entries) {
      if (monthOf(e) !== month) continue;
      const cur = m.get(e.account_id) ?? { in: 0, out: 0, transfers: 0, count: 0 };
      cur.count++;
      if (e.flow === "transfer" || e.flow === "card_payment") cur.transfers += Math.abs(e.amount);
      else if (e.amount > 0) cur.in += e.amount;
      else cur.out += Math.abs(e.amount);
      m.set(e.account_id, cur);
    }
    return m;
  }, [data.entries, month]);

  if (isLoading) return <p className="text-sm text-slate-500">Carregando suas contas…</p>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs text-slate-500">Dinheiro disponível</p>
          <p className="text-2xl font-bold text-slate-900">{fmtBRL(total)}</p>
        </div>
        <MonthPicker months={months} value={month} onChange={setMonth} />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {banks.map((a) => {
          const s = stats.get(a.id) ?? { in: 0, out: 0, transfers: 0, count: 0 };
          return (
            <Card key={a.id} className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Landmark className="h-4 w-4 shrink-0 text-slate-400" />
                    <p className="truncate font-semibold text-slate-900">{displayAccountName(a.name)}</p>
                  </div>
                  <p className="text-xs text-slate-500">
                    {a.institution ?? (a.origin === "manual" ? "Cadastro manual" : "")} {a.number ? `· ${a.number}` : ""}
                  </p>
                </div>
                <select
                  value={a.default_entity}
                  onChange={(e) => updateAccount.mutate({ id: a.id, patch: { default_entity: e.target.value } })}
                  className="h-7 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-600"
                >
                  {(Object.keys(ENTITIES) as EntityId[]).map((id) => (
                    <option key={id} value={id}>
                      {ENTITIES[id].label}
                    </option>
                  ))}
                </select>
              </div>

              {a.origin === "pluggy" ? (
                <div>
                  <p className="text-2xl font-bold text-slate-900">{fmtBRL(accountCashBalance(a))}</p>
                  {a.swept_cash ? (
                    <p className="text-xs text-slate-500">
                      inclui {fmtBRL(a.swept_cash)} na aplicação automática do banco
                    </p>
                  ) : null}
                </div>
              ) : (
                <p className="text-sm text-slate-500">Sem conexão com o banco</p>
              )}

              <div className="grid grid-cols-2 gap-2 text-sm">
                <div>
                  <p className="text-xs text-slate-500">Entrou</p>
                  <Money value={s.in} className="font-medium text-emerald-600" />
                </div>
                <div>
                  <p className="text-xs text-slate-500">Saiu</p>
                  <Money value={s.out} className="font-medium text-rose-600" />
                </div>
                <div>
                  <p className="text-xs text-slate-500">Transferências</p>
                  <Money value={s.transfers} className="font-medium text-slate-600" />
                </div>
                <div>
                  <p className="text-xs text-slate-500">Movimentos</p>
                  <p className="font-medium text-slate-700">{s.count}</p>
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-slate-100 pt-2">
                <span className="flex items-center gap-1 text-[11px] text-slate-400">
                  <RefreshCw className="h-3 w-3" />
                  {a.last_synced_at ? new Date(a.last_synced_at).toLocaleString("pt-BR") : "nunca sincronizado"}
                </span>
                <Link
                  to="/extrato"
                  search={{ conta: a.id }}
                  className="text-xs font-medium text-slate-700 underline-offset-2 hover:underline"
                >
                  ver extrato
                </Link>
              </div>
            </Card>
          );
        })}
      </div>

      {others.length > 0 && (
        <Card>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Formas de pagamento manuais</p>
          <div className="flex flex-wrap gap-2">
            {others.map((a) => {
              const s = stats.get(a.id) ?? { in: 0, out: 0, transfers: 0, count: 0 };
              return (
                <Link
                  key={a.id}
                  to="/extrato"
                  search={{ conta: a.id }}
                  className="rounded-full border border-slate-200 px-3 py-1 text-xs text-slate-600 hover:bg-slate-50"
                >
                  {displayAccountName(a.name)} · saiu {fmtBRL(s.out)}
                </Link>
              );
            })}
          </div>
        </Card>
      )}
    </div>
  );
}
