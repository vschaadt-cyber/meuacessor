import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { createManualEntry } from "@/functions/entries.functions";
import { ENTITIES } from "@/core/entities";
import { CategorySelect } from "./CategorySelect";
import type { EntityId, LedgerAccount } from "@/core/ledger/types";
import { parseMoney } from "@/components/budget/shared";
import { todayISO } from "@/core/ledger/spending";
import { displayAccountName } from "@/core/ledger/cash";

/** Com `onClose`, abre direto e sem botão (usado pelo "+"); sem ele, mostra o botão "Novo lançamento". */
export function NewEntryDialog({ accounts, onClose }: { accounts: LedgerAccount[]; onClose?: () => void }) {
  const qc = useQueryClient();
  const createFn = useServerFn(createManualEntry);
  const [shown, setShown] = useState(false);
  const open = onClose ? true : shown;
  const setOpen = (v: boolean) => (onClose ? !v && onClose() : setShown(v));
  const [flow, setFlow] = useState<"expense" | "income">("expense");
  const [accountId, setAccountId] = useState("");
  const [date, setDate] = useState(todayISO());
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("outros");
  const [entity, setEntity] = useState<EntityId>("pessoal");

  const value = parseMoney(amount) ?? 0;

  const save = useMutation({
    mutationFn: () =>
      createFn({
        data: {
          account_id: accountId,
          date,
          description: description.trim(),
          amount: value,
          flow,
          category,
          entity,
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["ledger"] });
      qc.invalidateQueries({ queryKey: ["budget"] });
      toast.success("Lançamento criado");
      setOpen(false);
      setDescription("");
      setAmount("");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Falha ao salvar"),
  });

  const valid = accountId && description.trim() && value > 0;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {!onClose && (
        <DialogTrigger asChild>
          <Button size="sm" className="h-9">
            <Plus className="mr-1.5 h-4 w-4" /> Novo lançamento
          </Button>
        </DialogTrigger>
      )}
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Novo lançamento</DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          <div className="inline-flex rounded-lg border border-slate-200 p-1">
            {(["expense", "income"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFlow(f)}
                className={`rounded-md px-4 py-2 text-sm ${flow === f ? "bg-slate-900 text-white" : "text-slate-600"}`}
              >
                {f === "expense" ? "Saída" : "Entrada"}
              </button>
            ))}
          </div>

          <Field label="Descrição">
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="h-11 w-full rounded-lg border border-slate-200 px-3 text-sm"
              placeholder="Ex: Padaria da esquina"
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Valor">
              <input
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                inputMode="decimal"
                className="h-11 w-full rounded-lg border border-slate-200 px-3 text-sm"
                placeholder="0,00"
              />
            </Field>
            <Field label="Data">
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="h-11 w-full rounded-lg border border-slate-200 px-3 text-sm"
              />
            </Field>
          </div>

          <Field label="Conta">
            <select
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className="h-11 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm"
            >
              <option value="">Escolha a conta</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {displayAccountName(a.name)}
                </option>
              ))}
            </select>
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Categoria">
              <CategorySelect
                value={category}
                kind={flow === "income" ? "income" : "expense"}
                onChange={setCategory}
                className="h-11 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm"
              />
            </Field>
            <Field label="De quem é">
              <select
                value={entity}
                onChange={(e) => setEntity(e.target.value as EntityId)}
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
        </div>

        <DialogFooter>
          <Button onClick={() => save.mutate()} disabled={!valid || save.isPending}>
            {save.isPending ? "Salvando…" : "Salvar"}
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
