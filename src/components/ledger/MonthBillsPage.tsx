import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, Circle, CreditCard, Repeat } from "lucide-react";
import { toast } from "sonner";
import { Card, SectionTitle } from "./Money";
import { MonthPicker } from "./MonthPicker";
import { Money } from "./Money";
import { currentMonth } from "@/hooks/useLedger";
import { ENTITIES } from "@/core/entities";
import {
  getMonthBills,
  setBillPaid,
  setRecurringPaid,
  type MonthBill,
} from "@/functions/recurring.functions";
import type { EntityId } from "@/core/ledger/types";
import { cn } from "@/lib/utils";

function monthOptions(): string[] {
  const out: string[] = [];
  const now = new Date();
  for (let i = -6; i <= 6; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  }
  return out.reverse();
}

export function MonthBillsPage() {
  const qc = useQueryClient();
  const fetchBills = useServerFn(getMonthBills);
  const billPaidFn = useServerFn(setBillPaid);
  const recPaidFn = useServerFn(setRecurringPaid);
  const [month, setMonth] = useState(currentMonth());
  const months = useMemo(monthOptions, []);

  const q = useQuery({
    queryKey: ["month-bills", month],
    queryFn: () => fetchBills({ data: { month } }),
    staleTime: 15_000,
  });
  const rows = q.data ?? [];

  const invalidate = () => qc.invalidateQueries({ queryKey: ["month-bills"] });
  const toggle = useMutation({
    mutationFn: async (row: MonthBill) =>
      row.kind === "fatura"
        ? billPaidFn({ data: { id: row.ref_id, paid: !row.paid } })
        : recPaidFn({ data: { recurring_id: row.ref_id, month, paid: !row.paid, amount: row.amount } }),
    onSuccess: invalidate,
    onError: (e) => toast.error(e instanceof Error ? e.message : "Falha ao atualizar"),
  });

  const open = rows.filter((r) => !r.paid);
  const paid = rows.filter((r) => r.paid);
  const totalOpen = open.reduce((s, r) => s + Number(r.amount), 0);
  const totalPaid = paid.reduce((s, r) => s + Number(r.amount), 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <MonthPicker months={months} value={month} onChange={setMonth} />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Card>
          <p className="text-xs text-slate-500">A pagar neste mês</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900">
            <Money value={totalOpen} />
          </p>
          <p className="text-xs text-slate-400">{open.length} conta(s)</p>
        </Card>
        <Card>
          <p className="text-xs text-slate-500">Já pago</p>
          <p className="mt-1 text-2xl font-semibold text-emerald-600">
            <Money value={totalPaid} />
          </p>
          <p className="text-xs text-slate-400">{paid.length} conta(s)</p>
        </Card>
      </div>

      {q.isLoading && <p className="text-sm text-slate-500">Carregando…</p>}

      <section>
        <SectionTitle title="A pagar" />
        <Card className="p-0">
          {open.length === 0 ? (
            <p className="p-6 text-center text-sm text-slate-500">Nada em aberto neste mês.</p>
          ) : (
            open.map((r) => <BillRow key={`${r.kind}-${r.ref_id}`} row={r} onToggle={() => toggle.mutate(r)} />)
          )}
        </Card>
      </section>

      <section>
        <SectionTitle title="Pagos" />
        <Card className="p-0">
          {paid.length === 0 ? (
            <p className="p-6 text-center text-sm text-slate-500">Nenhum pagamento registrado ainda.</p>
          ) : (
            paid.map((r) => <BillRow key={`${r.kind}-${r.ref_id}`} row={r} onToggle={() => toggle.mutate(r)} />)
          )}
        </Card>
      </section>
    </div>
  );
}

function BillRow({ row, onToggle }: { row: MonthBill; onToggle: () => void }) {
  const ent = ENTITIES[row.entity as EntityId];
  const Icon = row.kind === "fatura" ? CreditCard : Repeat;
  return (
    <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 first:border-t-0">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onToggle}
          aria-label={row.paid ? "Marcar como não pago" : "Marcar como pago"}
          className={cn("shrink-0", row.paid ? "text-emerald-600" : "text-slate-300 hover:text-slate-500")}
        >
          {row.paid ? <CheckCircle2 className="h-5 w-5" /> : <Circle className="h-5 w-5" />}
        </button>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-slate-900">{row.description}</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-1.5 py-0.5">
              <Icon className="h-3 w-3" />
              {row.kind}
            </span>
            {ent && (
              <span className={cn("rounded-full px-1.5 py-0.5", ent.chip, ent.chipText)}>{ent.label}</span>
            )}
            {row.account && <span>{row.account}</span>}
            {row.due_date && <span>vence {row.due_date.slice(8, 10)}/{row.due_date.slice(5, 7)}</span>}
          </div>
        </div>
      </div>
      <Money value={Number(row.amount)} className="shrink-0 text-sm font-semibold" />
    </div>
  );
}
