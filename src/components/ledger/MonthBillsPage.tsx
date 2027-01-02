import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, Circle, Copy, CreditCard, Paperclip, Pencil, Repeat } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { parseBoleto } from "@/core/ledger/boleto";
import { todayISO } from "@/core/ledger/spending";
import { CashOutlookCard } from "@/components/budget/CashOutlookCard";
import { Card, SectionTitle } from "./Money";
import { MonthPicker } from "./MonthPicker";
import { Money } from "./Money";
import { currentMonth } from "@/hooks/useLedger";
import { ENTITIES } from "@/core/entities";
import {
  getMonthBills,
  saveRecurringMonth,
  setBillPaid,
  setRecurringPaid,
  type MonthBill,
} from "@/functions/recurring.functions";
import { attachBillFile, getGoogleStatus } from "@/functions/google.functions";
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
  const saveMonthFn = useServerFn(saveRecurringMonth);
  const [editing, setEditing] = useState<MonthBill | null>(null);
  const [month, setMonth] = useState(currentMonth());
  const months = useMemo(monthOptions, []);

  const q = useQuery({
    queryKey: ["month-bills", month],
    queryFn: () => fetchBills({ data: { month } }),
    staleTime: 15_000,
  });
  const rows = q.data ?? [];

  // O clipe só aparece com o Google conectado.
  const fetchGoogle = useServerFn(getGoogleStatus);
  const google = useQuery({ queryKey: ["google"], queryFn: () => fetchGoogle(), staleTime: 60_000 });
  const attachFn = useServerFn(attachBillFile);
  const attach = useMutation({
    mutationFn: ({ row, file }: { row: MonthBill; file: File }) => {
      const form = new FormData();
      form.set("kind", row.kind);
      form.set("ref_id", row.ref_id);
      form.set("month", month);
      form.set("file", file);
      return attachFn({ data: form });
    },
    onSuccess: (res) => (res.ok ? toast.success(`No Drive: ${res.name}`) : toast.error(res.error)),
    onError: (e) => toast.error(e instanceof Error ? e.message : "Falha ao enviar"),
  });
  const onAttach =
    google.data?.status === "connected" && !google.data.missing.length
      ? (row: MonthBill, file: File) => {
          if (file.size > 5 * 1024 * 1024) toast.error("O arquivo precisa ter até 5 MB.");
          else attach.mutate({ row, file });
        }
      : undefined;

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["month-bills"] });
    qc.invalidateQueries({ queryKey: ["budget"] });
  };
  const saveMonth = useMutation({
    mutationFn: (v: { recurring_id: string; amount: number | null; boleto_code: string | null }) =>
      saveMonthFn({ data: { ...v, month } }),
    onSuccess: () => {
      invalidate();
      setEditing(null);
      toast.success("Valor do mês salvo");
    },
    onError: () => toast.error("Não consegui salvar o valor do mês."),
  });
  const toggle = useMutation({
    mutationFn: async (row: MonthBill) =>
      row.kind === "fatura"
        ? billPaidFn({ data: { id: row.ref_id, paid: !row.paid } })
        : recPaidFn({ data: { recurring_id: row.ref_id, month, paid: !row.paid, amount: row.estimated ? null : row.amount } }),
    onSuccess: invalidate,
    onError: (e) => toast.error(e instanceof Error ? e.message : "Falha ao atualizar"),
  });

  const open = rows.filter((r) => !r.paid);
  const paid = rows.filter((r) => r.paid);
  const totalOpen = open.reduce((s, r) => s + Number(r.amount), 0);
  const totalPaid = paid.reduce((s, r) => s + Number(r.amount), 0);

  return (
    <div className="space-y-4">
      <CashOutlookCard />
      <div className="flex flex-wrap items-center gap-2">
        <MonthPicker months={months} value={month} onChange={setMonth} />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Card>
          <p className="text-xs text-slate-500">A pagar neste mês</p>
          <p className="figure mt-1 text-lg min-[360px]:text-xl font-semibold text-slate-900 sm:text-2xl">
            <Money value={totalOpen} />
          </p>
          <p className="text-xs text-slate-500">{open.length} {open.length === 1 ? "conta" : "contas"}</p>
        </Card>
        <Card>
          <p className="text-xs text-slate-500">Já pago</p>
          <p className="figure mt-1 text-lg min-[360px]:text-xl font-semibold text-emerald-700 sm:text-2xl">
            <Money value={totalPaid} />
          </p>
          <p className="text-xs text-slate-500">{paid.length} {paid.length === 1 ? "conta" : "contas"}</p>
        </Card>
      </div>

      {q.isLoading && <p className="text-sm text-slate-500">Carregando…</p>}

      <section>
        <SectionTitle title="A pagar" />
        <Card className="p-0">
          {open.length === 0 ? (
            <p className="p-6 text-center text-sm text-slate-500">Nada em aberto neste mês.</p>
          ) : (
            open.map((r) => (
              <BillRow key={`${r.kind}-${r.ref_id}`} row={r} onToggle={() => toggle.mutate(r)} onEdit={() => setEditing(r)} onAttach={onAttach} />
            ))
          )}
        </Card>
      </section>

      <section>
        <SectionTitle title="Pagos" />
        <Card className="p-0">
          {paid.length === 0 ? (
            <p className="p-6 text-center text-sm text-slate-500">Nenhum pagamento registrado ainda.</p>
          ) : (
            paid.map((r) => <BillRow key={`${r.kind}-${r.ref_id}`} row={r} onToggle={() => toggle.mutate(r)} onAttach={onAttach} />)
          )}
        </Card>
      </section>

      {editing && (
        <MonthValueDialog
          key={editing.ref_id}
          row={editing}
          saving={saveMonth.isPending}
          onClose={() => setEditing(null)}
          onSave={(v) => saveMonth.mutate({ recurring_id: editing.ref_id, ...v })}
        />
      )}
    </div>
  );
}

/** "1.234,56", "1234,56" e "1234.56" viram 1234.56; vazio ou inválido vira null. */
function parseMoney(text: string): number | null {
  const t = text.trim();
  const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  return t && Number.isFinite(n) && n > 0 ? n : null;
}

function MonthValueDialog({
  row,
  saving,
  onClose,
  onSave,
}: {
  row: MonthBill;
  saving: boolean;
  onClose: () => void;
  onSave: (v: { amount: number | null; boleto_code: string | null }) => void;
}) {
  const [amount, setAmount] = useState(row.estimated ? "" : row.amount.toFixed(2).replace(".", ","));
  const [code, setCode] = useState(row.boleto_code ?? "");
  const digits = code.replace(/[\s.-]/g, "");
  const boleto = parseBoleto(digits, todayISO());
  const codeOk = !digits || boleto != null;
  const amountOk = !amount.trim() || parseMoney(amount) != null;

  const changeCode = (v: string) => {
    setCode(v);
    const b = parseBoleto(v, todayISO());
    if (b?.amount) setAmount(b.amount.toFixed(2).replace(".", ","));
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{row.description}: este mês</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-600">Código do boleto (opcional)</span>
            <textarea
              value={code}
              rows={2}
              inputMode="numeric"
              onChange={(e) => changeCode(e.target.value)}
              placeholder="Cole a linha digitável e o valor é preenchido"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
            />
          </label>
          {!codeOk && <p className="text-xs text-rose-600">Código incompleto ou com número errado.</p>}
          {boleto?.dueDate && (
            <p className="text-xs text-slate-500">
              Vence em {boleto.dueDate.slice(8, 10)}/{boleto.dueDate.slice(5, 7)}/{boleto.dueDate.slice(0, 4)}
            </p>
          )}
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-600">Valor deste mês</span>
            <input
              value={amount}
              inputMode="decimal"
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Vazio = usar o valor cadastrado"
              className="h-9 w-full rounded-lg border border-slate-200 px-3 text-sm"
            />
          </label>
        </div>
        <DialogFooter>
          <Button
            disabled={saving || !codeOk || !amountOk}
            onClick={() => onSave({ amount: parseMoney(amount), boleto_code: digits || null })}
          >
            {saving ? "Salvando…" : "Salvar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${what} copiado`);
  } catch {
    toast.error("Não consegui copiar.");
  }
}

function BillRow({
  row,
  onToggle,
  onEdit,
  onAttach,
}: {
  row: MonthBill;
  onToggle: () => void;
  onEdit?: () => void;
  onAttach?: (row: MonthBill, file: File) => void;
}) {
  const ent = ENTITIES[row.entity as EntityId];
  const Icon = row.kind === "fatura" ? CreditCard : Repeat;
  return (
    <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-4 py-3 first:border-t-0">
      <div className="flex min-w-0 items-center gap-1">
        <button
          type="button"
          onClick={onToggle}
          aria-label={row.paid ? "Marcar como não pago" : "Marcar como pago"}
          className={cn("-my-2 -ml-3 flex h-11 w-11 shrink-0 items-center justify-center", row.paid ? "text-emerald-600" : "text-slate-400 hover:text-slate-600")}
        >
          {row.paid ? <CheckCircle2 className="h-6 w-6" /> : <Circle className="h-6 w-6" />}
        </button>
        <div className="min-w-0">
          <p className="line-clamp-2 text-base leading-snug text-slate-900">{row.description}</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-1.5 py-0.5">
              <Icon className="h-3 w-3" />
              {row.kind === "fatura" ? "fatura" : "conta fixa"}
            </span>
            {ent && (
              <span className={cn("rounded-full px-1.5 py-0.5", ent.chip, ent.chipText)}>{ent.label}</span>
            )}
            {row.account && <span>{row.account}</span>}
            {row.due_date && <span>vence {row.due_date.slice(8, 10)}/{row.due_date.slice(5, 7)}</span>}
            {!row.paid && row.boleto_code && (
              <CopyButton label="Copiar boleto" onClick={() => copy(row.boleto_code!, "Código do boleto")} />
            )}
            {!row.paid && row.payment_method === "pix" && row.payment_key && (
              <CopyButton label="Copiar Pix" onClick={() => copy(row.payment_key!, "Pix")} />
            )}
          </div>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <div className="text-right">
          <Money value={Number(row.amount)} className="block text-sm font-semibold" />
          {row.estimated && <span className="block text-xs text-slate-500">estimado</span>}
        </div>
        {onEdit && row.kind === "recorrente" && (
          <button type="button" onClick={onEdit} aria-label="Informar valor do mês" className="-my-2 -mr-3 flex h-11 w-11 items-center justify-center text-slate-500 hover:text-slate-800">
            <Pencil className="h-4 w-4" />
          </button>
        )}
        {onAttach && (
          <label
            className="-my-2 flex h-11 w-9 cursor-pointer items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-600"
            title={row.paid ? "Anexar comprovante" : "Anexar boleto"}
          >
            <Paperclip className="h-4 w-4" />
            <span className="sr-only">{row.paid ? "Anexar comprovante" : "Anexar boleto"}</span>
            <input
              type="file"
              accept="image/*,application/pdf"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) onAttach(row, file);
              }}
            />
          </label>
        )}
      </div>
    </div>
  );
}

function CopyButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
    >
      <Copy className="h-3 w-3" /> {label}
    </button>
  );
}
