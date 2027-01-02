import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Info, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { moneyText, parseMoney } from "@/components/budget/shared";
import { Card, Money, SectionTitle } from "./Money";
import { CategorySelect } from "./CategorySelect";
import { ENTITIES } from "@/core/entities";
import {
  deleteRecurring,
  listRecurring,
  saveRecurring,
  type RecurringRow,
} from "@/functions/recurring.functions";
import type { EntityId } from "@/core/ledger/types";
import { cn } from "@/lib/utils";

const METHODS = [
  ["pix", "Pix"],
  ["boleto", "Boleto"],
  ["dinheiro", "Dinheiro"],
  ["debito", "Débito automático"],
  ["cartao", "Cartão"],
] as const;

const blank = (): RecurringRow => ({
  id: "",
  description: "",
  amount: 0,
  due_day: 5,
  category: "outros",
  entity: "pessoal",
  payment_method: "pix",
  match_key: null,
  starts_on: new Date().toISOString().slice(0, 10),
  ends_on: null,
  active: true,
  notes: null,
  amount_varies: false,
  payment_key: null,
});

/** `startNew` abre o cadastro direto; `onStarted` limpa o pedido, para o "+" funcionar de novo. */
export function RecurringPage({ startNew = false, onStarted }: { startNew?: boolean; onStarted?: () => void }) {
  const qc = useQueryClient();
  const listFn = useServerFn(listRecurring);
  const saveFn = useServerFn(saveRecurring);
  const delFn = useServerFn(deleteRecurring);
  const [editing, setEditing] = useState<RecurringRow | null>(null);

  useEffect(() => {
    if (!startNew) return;
    setEditing(blank());
    onStarted?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startNew]);

  const q = useQuery({ queryKey: ["recurring"], queryFn: () => listFn(), staleTime: 30_000 });
  const rows = q.data ?? [];
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["recurring"] });
    qc.invalidateQueries({ queryKey: ["month-bills"] });
    qc.invalidateQueries({ queryKey: ["budget"] });
  };

  const save = useMutation({
    mutationFn: (row: RecurringRow) =>
      saveFn({
        data: {
          ...(row.id ? { id: row.id } : {}),
          description: row.description.trim(),
          amount: Number(row.amount),
          due_day: Number(row.due_day),
          category: row.category,
          entity: row.entity as EntityId,
          payment_method: row.payment_method as "pix",
          match_key: row.match_key?.trim() || null,
          starts_on: row.starts_on,
          ends_on: row.ends_on || null,
          active: row.active,
          notes: row.notes?.trim() || null,
          amount_varies: row.amount_varies,
          payment_key: row.payment_key?.trim() || null,
        },
      }),
    onSuccess: () => {
      invalidate();
      setEditing(null);
      toast.success("Conta fixa salva");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Falha ao salvar"),
  });

  const remove = useMutation({
    mutationFn: (id: string) => delFn({ data: { id } }),
    onSuccess: invalidate,
    onError: (e) => toast.error(e instanceof Error ? e.message : "Falha ao excluir"),
  });

  const total = rows.filter((r) => r.active).reduce((s, r) => s + Number(r.amount), 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="inline-flex items-center gap-1.5 text-xs text-slate-500">
          <Info className="h-3.5 w-3.5" />
          São lembretes: o gasto só conta quando o banco registra.
        </p>
        <Button className="h-11 rounded-full" onClick={() => setEditing(blank())}>
          <Plus className="mr-1.5 h-4 w-4" /> Nova conta fixa
        </Button>
      </div>

      <Card>
        <p className="text-xs text-slate-500">Total mensal previsto (ativos)</p>
        <p className="mt-1 text-2xl font-semibold text-slate-900">
          <Money value={total} />
        </p>
      </Card>

      <section>
        <SectionTitle title="Suas contas fixas" />
        <Card className="p-0">
          {q.isLoading && <p className="p-6 text-center text-sm text-slate-500">Carregando…</p>}
          {!q.isLoading && rows.length === 0 && (
            <p className="p-6 text-center text-sm text-slate-500">Nenhuma conta fixa cadastrada.</p>
          )}
          {rows.map((r) => {
            const ent = ENTITIES[r.entity as EntityId];
            return (
              <div
                key={r.id}
                className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 first:border-t-0"
              >
                <div className="min-w-0">
                  <p className={cn("truncate text-sm font-medium", r.active ? "text-slate-900" : "text-slate-400 line-through")}>
                    {r.description}
                  </p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                    <span>dia {r.due_day}</span>
                    {ent && <span className={cn("rounded-full px-1.5 py-0.5", ent.chip, ent.chipText)}>{ent.label}</span>}
                    <span>{METHODS.find((m) => m[0] === r.payment_method)?.[1] ?? r.payment_method}</span>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {r.amount_varies && <span className="text-[11px] text-slate-400">em média</span>}
                  <Money value={Number(r.amount)} className="text-sm font-semibold" />
                  <button type="button" onClick={() => setEditing(r)} aria-label="Editar" className="-my-2 -mr-2 flex h-11 w-11 items-center justify-center text-slate-500 hover:text-slate-800">
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (confirm(`Excluir a conta fixa "${r.description}"?`)) remove.mutate(r.id);
                    }}
                    aria-label="Excluir"
                    className="-my-2 -mr-3 flex h-11 w-11 items-center justify-center text-slate-500 hover:text-rose-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </Card>
      </section>

      {editing && (
        <RecurringDialog
          key={editing.id || "new"}
          row={editing}
          onClose={() => setEditing(null)}
          onSave={(r) => save.mutate(r)}
          saving={save.isPending}
        />
      )}
    </div>
  );
}

function RecurringDialog({
  row,
  onClose,
  onSave,
  saving,
}: {
  row: RecurringRow;
  onClose: () => void;
  onSave: (r: RecurringRow) => void;
  saving: boolean;
}) {
  const [d, setDraft] = useState(row);
  // Texto enquanto digita: virar número a cada tecla engolia a vírgula ("129,90" virava 12990).
  const [amountText, setAmountText] = useState(row.id ? moneyText(Number(row.amount)) : "");
  const amount = parseMoney(amountText) ?? 0;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{row.id ? "Editar conta fixa" : "Nova conta fixa"}</DialogTitle>
        </DialogHeader>
          <div className="space-y-3">
            <Field label="Descrição">
              <input
                value={d.description}
                onChange={(e) => setDraft({ ...d, description: e.target.value })}
                className="h-11 w-full rounded-lg border border-slate-200 px-3 text-sm"
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={d.amount_varies ? "Valor médio" : "Valor"}>
                <input
                  value={amountText}
                  inputMode="decimal"
                  placeholder="0,00"
                  onChange={(e) => setAmountText(e.target.value)}
                  className="h-11 w-full rounded-lg border border-slate-200 px-3 text-sm"
                />
              </Field>
              <Field label="Dia do vencimento">
                <input
                  type="number"
                  min={1}
                  max={31}
                  value={d.due_day}
                  onChange={(e) => setDraft({ ...d, due_day: Number(e.target.value) || 1 })}
                  className="h-11 w-full rounded-lg border border-slate-200 px-3 text-sm"
                />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Categoria">
                <CategorySelect
                  value={d.category}
                  onChange={(slug) => setDraft({ ...d, category: slug })}
                  className="h-11 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm"
                />
              </Field>
              <Field label="De quem é">
                <select
                  value={d.entity}
                  onChange={(e) => setDraft({ ...d, entity: e.target.value })}
                  className="h-11 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm"
                >
                  {(Object.keys(ENTITIES) as EntityId[]).map((id) => (
                    <option key={id} value={id}>
                      {ENTITIES[id].label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <label className="flex min-h-11 items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={d.amount_varies}
                onChange={(e) => setDraft({ ...d, amount_varies: e.target.checked })}
              />
              O valor muda todo mês
            </label>
            <Field label="Forma de pagamento">
              <select
                value={d.payment_method}
                onChange={(e) => setDraft({ ...d, payment_method: e.target.value })}
                className="h-11 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm"
              >
                {METHODS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
            {d.payment_method === "pix" && (
              <Field label="Chave Pix de quem recebe (opcional)">
                <input
                  value={d.payment_key ?? ""}
                  maxLength={140}
                  onChange={(e) => setDraft({ ...d, payment_key: e.target.value })}
                  className="h-11 w-full rounded-lg border border-slate-200 px-3 text-sm"
                />
              </Field>
            )}
            <Field label="Nome que aparece no extrato (opcional)">
              <input
                value={d.match_key ?? ""}
                onChange={(e) => setDraft({ ...d, match_key: e.target.value })}
                placeholder="Ex: unimed"
                className="h-11 w-full rounded-lg border border-slate-200 px-3 text-sm"
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Começa em">
                <input
                  type="date"
                  value={d.starts_on}
                  onChange={(e) => setDraft({ ...d, starts_on: e.target.value })}
                  className="h-11 w-full rounded-lg border border-slate-200 px-3 text-sm"
                />
              </Field>
              <Field label="Termina em (opcional)">
                <input
                  type="date"
                  value={d.ends_on ?? ""}
                  onChange={(e) => setDraft({ ...d, ends_on: e.target.value || null })}
                  className="h-11 w-full rounded-lg border border-slate-200 px-3 text-sm"
                />
              </Field>
            </div>
            <label className="flex min-h-11 items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={d.active}
                onChange={(e) => setDraft({ ...d, active: e.target.checked })}
              />
              Ativa
            </label>
          </div>
        <DialogFooter>
          <Button
            onClick={() => onSave({ ...d, amount })}
            disabled={saving || !d.description.trim() || amount <= 0}
          >
            {saving ? "Salvando…" : "Salvar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-slate-600">{label}</span>
      {children}
    </label>
  );
}
