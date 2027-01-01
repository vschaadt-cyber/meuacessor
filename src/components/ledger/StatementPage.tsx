import { useMemo, useState } from "react";
import { Card } from "./Money";
import { monthOf, useLedger, useLedgerMutations, availableMonths, latestMonthWithEntries, monthLabel } from "@/hooks/useLedger";
import { ENTITIES } from "@/core/entities";
import { useCategories } from "@/hooks/useCategories";
import { CategorySelect } from "./CategorySelect";
import { fmtBRL } from "@/core/format";
import { FLOW_LABEL, type EntityId, type Flow, type LedgerEntry } from "@/core/ledger/types";
import { entryDisplay } from "@/core/ledger/display";
import { displayAccountName } from "@/core/ledger/cash";
import { NewEntryDialog } from "./NewEntryDialog";
import { DeleteEntryButton } from "./DeleteEntryButton";

const FLOWS: Flow[] = ["expense", "income", "transfer", "card_payment", "investment"];

function norm(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export function StatementPage({ initialAccount }: { initialAccount?: string }) {
  const { data, isLoading } = useLedger();
  const { updateEntry } = useLedgerMutations();
  const { expense: expenseCategories } = useCategories();


  const [account, setAccount] = useState(initialAccount ?? "");
  const [pickedMonth, setMonth] = useState<string | null>(null);
  const [entity, setEntity] = useState("");
  const [category, setCategory] = useState("");
  const [flow, setFlow] = useState("");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");

  const months = useMemo(() => availableMonths(data.entries), [data.entries]);
  // Até alguém escolher um mês, abre no último que tem lançamentos da conta filtrada.
  const month = pickedMonth ?? latestMonthWithEntries(data.entries, account);
  const accounts = data.accounts;
  const accMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  const rows = useMemo(() => {
    const term = norm(q.trim());
    return data.entries
      .filter((e) => (!account || e.account_id === account))
      .filter((e) => (!month || monthOf(e) === month))
      .filter((e) => (!entity || e.entity === entity))
      .filter((e) => (!category || e.category === category))
      .filter((e) => (!flow || e.flow === flow))
      .filter((e) => (!status || e.status === status))
      .filter((e) => !term || norm(`${e.description} ${e.description_raw ?? ""}`).includes(term))
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 800);
  }, [data.entries, account, month, entity, category, flow, status, q]);

  const sum = rows.reduce((s, e) => s + e.amount, 0);

  if (isLoading) return <p className="text-sm text-slate-500">Carregando seu extrato…</p>;

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <NewEntryDialog accounts={accounts} />
      </div>
      <Card className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar…"
            className="h-9 min-w-[160px] flex-1 rounded-lg border border-slate-200 px-3 text-sm"
          />
          <Select value={month} onChange={setMonth} placeholder="Todo o período" options={months.map((m) => [m, monthLabel(m)] as [string, string])} />
          <Select
            value={account}
            onChange={setAccount}
            placeholder="Todas as contas"
            options={accounts.map((a) => [a.id, displayAccountName(a.name)])}
          />
          <Select
            value={entity}
            onChange={setEntity}
            placeholder="Todas as entidades"
            options={(Object.keys(ENTITIES) as EntityId[]).map((id) => [id, ENTITIES[id].label])}
          />
          <Select
            value={category}
            onChange={setCategory}
            placeholder="Todas as categorias"
            options={expenseCategories.map((c) => [c.slug, c.label] as [string, string])}
          />
          <Select value={flow} onChange={setFlow} placeholder="Todos os tipos" options={FLOWS.map((f) => [f, FLOW_LABEL[f]])} />
          <Select
            value={status}
            onChange={setStatus}
            placeholder="Todas as situações"
            options={[
              ["review", "Precisa revisar"],
              ["classified", "Classificado"],
            ]}
          />
        </div>
        <p className="text-xs text-slate-500">
          {rows.length} lançamentos · saldo do filtro <strong className="tabular-nums">{fmtBRL(sum)}</strong>
        </p>
      </Card>

      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[920px] text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2">Data</th>
              <th className="px-3 py-2">Descrição</th>
              <th className="px-3 py-2">Onde</th>
              <th className="px-3 py-2">Tipo</th>
              <th className="px-3 py-2">Categoria</th>
              <th className="px-3 py-2">Conta</th>
               <th className="px-3 py-2 text-right">Valor</th>
               <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => {
              const acc = accMap.get(e.account_id);

              return (
                <tr key={e.id} className="border-t border-slate-100 hover:bg-slate-50/70">
                  <td className="whitespace-nowrap px-3 py-2 text-slate-500">
                    {new Date(`${e.date}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" })}
                  </td>
                  <td className="px-3 py-2">
                    <DescriptionCell
                      entry={e}
                      onSave={(v) => updateEntry.mutate({ id: e.id, patch: { description: v } })}
                    />
                    <div className="flex gap-1.5 px-1 text-[11px] text-slate-400">
                      {e.status === "review" && <span className="text-amber-600">precisa revisar</span>}
                      {e.installment_number && (
                        <span>
                          parcela {e.installment_number}/{e.total_installments}
                        </span>
                      )}
                      {e.origin !== "pluggy" && <span>{e.origin === "file" ? "arquivo" : e.origin}</span>}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-slate-500">{acc ? displayAccountName(acc.name) : "—"}</td>
                  <td className="px-3 py-2">
                    <select
                      value={e.flow}
                      onChange={(ev) => updateEntry.mutate({ id: e.id, patch: { flow: ev.target.value }, learn: false })}
                      className="rounded border border-slate-200 bg-white px-1 py-0.5 text-xs"
                    >
                      {FLOWS.map((f) => (
                        <option key={f} value={f}>
                          {FLOW_LABEL[f]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <CategorySelect
                      value={e.category}
                      kind={e.flow === "income" ? "income" : "expense"}
                      onChange={(slug) => updateEntry.mutate({ id: e.id, patch: { category: slug } })}
                      className="rounded border border-slate-200 px-1 py-0.5 text-xs"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <select
                      value={e.entity}
                      onChange={(ev) => updateEntry.mutate({ id: e.id, patch: { entity: ev.target.value } })}
                      className="rounded border border-slate-200 bg-white px-1 py-0.5 text-xs"
                    >
                      {(Object.keys(ENTITIES) as EntityId[]).map((id) => (
                        <option key={id} value={id}>
                          {ENTITIES[id].label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${e.amount < 0 ? "text-rose-600" : "text-emerald-600"}`}>
                    {fmtBRL(e.amount)}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {e.origin === "manual" && <DeleteEntryButton id={e.id} />}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <p className="p-6 text-center text-sm text-slate-500">Nenhum lançamento com esses filtros.</p>}
      </Card>
    </div>
  );
}

function Select({
  value,
  onChange,
  placeholder,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  options: [string, string][];
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-700"
    >
      <option value="">{placeholder}</option>
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}

function DescriptionCell({
  entry,
  onSave,
}: {
  entry: LedgerEntry;
  onSave: (value: string) => void;
}) {
  const view = entryDisplay(entry);
  const [editing, setEditing] = useState(false);

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="w-full min-w-[160px] rounded px-1 py-0.5 text-left hover:bg-white"
      >
        <span className="inline-flex items-center gap-1.5" title={view.title}>
          {view.isPix && <span className="text-teal-600" role="img" aria-label="PIX">◆</span>}
          <span className="text-slate-800">{view.label}</span>
          {view.direction && (
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                view.direction === "Recebido" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
              }`}
            >
              {view.direction}
            </span>
          )}
        </span>
      </button>
    );
  }

  return (
    <input
      autoFocus
      defaultValue={view.name}
      onBlur={(ev) => {
        const v = ev.target.value.trim();
        setEditing(false);
        if (v && v !== entry.description && v !== view.name) onSave(v);
      }}
      onKeyDown={(ev) => {
        if (ev.key === "Enter") (ev.target as HTMLInputElement).blur();
        if (ev.key === "Escape") setEditing(false);
      }}
      className="w-full min-w-[160px] rounded border border-slate-300 bg-white px-1 py-0.5"
    />
  );
}
