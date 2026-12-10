import { useState } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { fmtBRL } from "@/core/format";
import { useCategories } from "@/hooks/useCategories";
import { displayAccountName } from "@/core/ledger/cash";
import { entryDisplay } from "@/core/ledger/display";
import type { LedgerAccount, LedgerBill, LedgerEntry } from "@/core/ledger/types";

function fmtDate(d: string) {
  return new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" });
}

export function EntryList({
  rows,
  accounts,
}: {
  rows: LedgerEntry[];
  accounts: Map<string, LedgerAccount>;
}) {
  const { resolve } = useCategories();
  if (rows.length === 0) return <p className="py-6 text-sm text-slate-500">Nenhum lançamento neste grupo.</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {[...rows]
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((e) => {
          const view = entryDisplay(e);
          const cat = resolve(e.category);
          return (
            <li key={e.id} className="flex items-start justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm text-slate-800" title={view.title}>
                  {view.isPix && <span className="mr-1 text-teal-600">◆</span>}
                  {view.label}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {fmtDate(e.date)} · {displayAccountName(accounts.get(e.account_id)?.name)} · {cat.label}
                </p>
              </div>
              <span
                className={`shrink-0 tabular-nums text-sm font-medium ${e.amount < 0 ? "text-rose-600" : "text-emerald-600"}`}
              >
                {fmtBRL(e.amount)}
              </span>
            </li>
          );
        })}
    </ul>
  );
}

export function BillList({
  bills,
  accounts,
  entries,
}: {
  bills: LedgerBill[];
  accounts: Map<string, LedgerAccount>;
  entries: LedgerEntry[];
}) {
  const [open, setOpen] = useState<string | null>(null);
  if (bills.length === 0) return <p className="py-6 text-sm text-slate-500">Nenhuma fatura neste mês.</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {bills.map((b) => {
        const rows = entries.filter((e) => e.bill_id === b.id && !e.superseded && e.flow === "expense" && e.amount < 0);
        return (
          <li key={b.id} className="py-2.5">
            <button
              type="button"
              onClick={() => setOpen(open === b.id ? null : b.id)}
              className="flex w-full items-start justify-between gap-3 text-left"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-slate-800">
                  {displayAccountName(accounts.get(b.account_id)?.name)}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  vence {b.due_date ? fmtDate(b.due_date) : "—"}
                  {b.paid ? ` · paga${b.paid_at ? ` em ${fmtDate(b.paid_at)}` : ""}` : " · em aberto"} · {rows.length} compras
                </p>
              </div>
              <span className={`shrink-0 tabular-nums text-sm font-semibold ${b.paid ? "text-slate-500" : "text-rose-600"}`}>
                {fmtBRL(b.total)}
              </span>
            </button>
            {open === b.id && (
              <div className="mt-2 rounded-lg bg-slate-50 px-3">
                <EntryList rows={rows} accounts={accounts} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function DetailSheet({
  open,
  onClose,
  title,
  subtitle,
  total,
  count,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle: string;
  total: number;
  count: number;
  children: React.ReactNode;
}) {
  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader className="text-left">
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{subtitle}</SheetDescription>
        </SheetHeader>
        <div className="mt-2 flex items-baseline justify-between rounded-xl bg-slate-50 px-3 py-2">
          <span className="text-xs text-slate-500">{count} lançamentos</span>
          <strong className="tabular-nums text-slate-900">{fmtBRL(total)}</strong>
        </div>
        <div className="mt-1">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
