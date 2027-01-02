import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { ENTITIES, ENTITY_IDS } from "@/core/entities";
import { fmtBRL } from "@/core/format";
import { displayAccountName } from "@/core/ledger/cash";
import { entryDisplay } from "@/core/ledger/display";
import { FLOW_LABEL, type EntityId, type Flow, type LedgerEntry } from "@/core/ledger/types";
import { useLedger, useLedgerMutations } from "@/hooks/useLedger";
import { CategorySelect } from "./CategorySelect";
import { DeleteEntryButton } from "./DeleteEntryButton";

const field = "h-12 w-full rounded-xl border border-slate-200 bg-white px-3 text-slate-900";

/** Ver e corrigir um lançamento no celular. Só grava o que mudou. */
export function EntrySheet({ entry, onClose }: { entry: LedgerEntry; onClose: () => void }) {
  const { data } = useLedger();
  const { updateEntry } = useLedgerMutations();
  const view = entryDisplay(entry);
  const account = data.accounts.find((a) => a.id === entry.account_id);
  const [name, setName] = useState(view.name);
  const [category, setCategory] = useState(entry.category);
  const [entity, setEntity] = useState<EntityId>(entry.entity);
  const [flow, setFlow] = useState<Flow>(entry.flow);

  const patch: { description?: string; category?: string; entity?: string; flow?: string } = {};
  if (name.trim() && name.trim() !== view.name) patch.description = name.trim();
  if (category !== entry.category) patch.category = category;
  if (entity !== entry.entity) patch.entity = entity;
  if (flow !== entry.flow) patch.flow = flow;
  const changed = Object.keys(patch).length > 0;
  const review = entry.status === "review";

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="bottom"
        // O foco vai para a folha, não para um campo: o teclado não pode cobrir tudo ao abrir.
        tabIndex={-1}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement | null)?.focus();
        }}
        className="max-h-[92dvh] overflow-y-auto rounded-t-3xl outline-none border-0 p-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]"
      >
        <SheetTitle className="pr-10 text-lg leading-snug">{view.name}</SheetTitle>
        <p className={`figure mt-1 text-3xl font-bold ${entry.amount > 0 ? "text-emerald-700" : "text-slate-900"}`}>
          {fmtBRL(entry.amount)}
        </p>
        <SheetDescription className="mt-1 text-sm text-slate-600">
          {new Date(`${entry.date}T12:00:00`).toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" })}
          {account && `, ${displayAccountName(account.name)}${account.kind === "card" ? " cartão" : ""}`}
          {entry.installment_number ? `, parcela ${entry.installment_number} de ${entry.total_installments}` : ""}
        </SheetDescription>

        <div className="mt-5 space-y-4">
          <Field label="Categoria">
            <CategorySelect
              value={category}
              kind={flow === "income" ? "income" : "expense"}
              onChange={setCategory}
              label="Categoria"
              className={field}
            />
          </Field>
          <Field label="De quem é">
            <div role="group" aria-label="De quem é" className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
              {ENTITY_IDS.map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={entity === id}
                  onClick={() => setEntity(id)}
                  className={`h-11 rounded-lg text-sm font-medium ${entity === id ? "bg-slate-900 text-white" : "text-slate-700"}`}
                >
                  {ENTITIES[id].label}
                </button>
              ))}
            </div>
          </Field>
          <Field label="Nome">
            <input aria-label="Nome" value={name} onChange={(e) => setName(e.target.value)} className={field} />
          </Field>
          <Field label="Tipo">
            <select aria-label="Tipo" value={flow} onChange={(e) => setFlow(e.target.value as Flow)} className={field}>
              {(Object.keys(FLOW_LABEL) as Flow[]).map((f) => (
                <option key={f} value={f}>
                  {FLOW_LABEL[f]}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <p className="mt-4 text-sm text-slate-600">
          Nome, categoria e de quem é valem também para as próximas vezes neste lugar.
        </p>
        <div className="mt-3 flex items-center gap-2">
          <Button
            className="h-12 flex-1 rounded-full text-base"
            disabled={updateEntry.isPending || (!changed && !review)}
            onClick={() =>
              updateEntry.mutate(
                { id: entry.id, patch: changed ? patch : { status: "classified" } },
                {
                  onSuccess: () => {
                    toast.success("Lançamento salvo");
                    onClose();
                  },
                  onError: () => toast.error("Não consegui salvar. Tente de novo."),
                },
              )
            }
          >
            {updateEntry.isPending ? "Salvando…" : !changed && review ? "Está certo assim" : "Salvar"}
          </Button>
          {entry.origin === "manual" && <DeleteEntryButton id={entry.id} onDeleted={onClose} />}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium text-slate-700">{label}</p>
      {children}
    </div>
  );
}
