import { useMemo, useState } from "react";
import { Plus, Trash2, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { Card, SectionTitle } from "./Money";
import { useLedger, useLedgerMutations } from "@/hooks/useLedger";
import { displayAccountName } from "@/core/ledger/cash";
import { ENTITIES } from "@/core/entities";
import { CategorySelect } from "./CategorySelect";
import type { EntityId } from "@/core/ledger/types";

export function RulesPage() {
  const { data, isLoading } = useLedger();
  const { saveRule, deleteRule, applyRules } = useLedgerMutations();
  const [q, setQ] = useState("");
  const [draft, setDraft] = useState({ match_key: "", account_id: "", entity: "pessoal", category: "" });

  const accMap = useMemo(() => new Map(data.accounts.map((a) => [a.id, displayAccountName(a.name)])), [data.accounts]);
  const rules = useMemo(
    () => data.rules.filter((r) => !q || r.match_key.includes(q.toLowerCase())).sort((a, b) => a.match_key.localeCompare(b.match_key)),
    [data.rules, q],
  );

  if (isLoading) return <p className="text-sm text-slate-500">Carregando…</p>;

  return (
    <div className="space-y-4">
      <Card>
        <SectionTitle
          title="Nova regra"
          hint="quando o nome do lançamento contiver este texto, ele recebe automaticamente esta classificação"
        />
        <div className="flex flex-wrap gap-2">
          <input
            value={draft.match_key}
            onChange={(e) => setDraft({ ...draft, match_key: e.target.value })}
            placeholder="Texto do lançamento (ex.: azul seguros)"
            className="h-9 min-w-[200px] flex-1 rounded-lg border border-slate-200 px-3 text-sm"
          />
          <select
            value={draft.account_id}
            onChange={(e) => setDraft({ ...draft, account_id: e.target.value })}
            className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm"
          >
            <option value="">Qualquer conta/cartão</option>
            {data.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {displayAccountName(a.name)}
              </option>
            ))}
          </select>
          <select
            value={draft.entity}
            onChange={(e) => setDraft({ ...draft, entity: e.target.value })}
            className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm"
          >
            {(Object.keys(ENTITIES) as EntityId[]).map((id) => (
              <option key={id} value={id}>
                {ENTITIES[id].label}
              </option>
            ))}
          </select>
          <CategorySelect
            value={draft.category}
            onChange={(slug) => setDraft({ ...draft, category: slug })}
            placeholder="Manter categoria"
            allowEmpty
            className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm"
          />
          <button
            onClick={() => {
              const key = draft.match_key.trim().toLowerCase();
              if (!key) return toast.error("Escreva o texto do lançamento");
              saveRule.mutate(
                {
                  match_key: key,
                  account_id: draft.account_id || null,
                  entity: draft.entity,
                  category: draft.category || null,
                  clean_name: null,
                },
                {
                  onSuccess: () => {
                    toast.success("Regra salva");
                    setDraft({ match_key: "", account_id: "", entity: "pessoal", category: "" });
                  },
                  onError: (e) => toast.error(String(e)),
                },
              );
            }}
            className="flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-sm font-medium text-white hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" /> Salvar
          </button>
        </div>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar regra…"
          className="h-9 w-56 rounded-lg border border-slate-200 px-3 text-sm"
        />
        <button
          onClick={() =>
            applyRules.mutate(undefined, {
              onSuccess: (r: any) => toast.success(`${r?.updated ?? 0} lançamentos reclassificados`),
              onError: (e) => toast.error(String(e)),
            })
          }
          disabled={applyRules.isPending}
          className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          <Wand2 className="h-4 w-4" /> {applyRules.isPending ? "Aplicando…" : "Aplicar regras agora"}
        </button>
      </div>

      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2">Quando contiver</th>
              <th className="px-3 py-2">Em</th>
              <th className="px-3 py-2">Classifica como</th>
              <th className="px-3 py-2">Categoria</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {rules.map((r) => (
              <tr key={r.id} className="border-t border-slate-100">
                <td className="px-3 py-2 text-slate-800">{r.match_key}</td>
                <td className="px-3 py-2 text-slate-500">{r.account_id ? accMap.get(r.account_id) ?? "—" : "qualquer"}</td>
                <td className="px-3 py-2">
                  <select
                    value={r.entity ?? ""}
                    onChange={(e) => saveRule.mutate({ ...r, entity: e.target.value || null })}
                    className="rounded border border-slate-200 bg-white px-1 py-0.5 text-xs"
                  >
                    <option value="">—</option>
                    {(Object.keys(ENTITIES) as EntityId[]).map((id) => (
                      <option key={id} value={id}>
                        {ENTITIES[id].label}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-3 py-2">
                  <CategorySelect
                    value={r.category ?? ""}
                    onChange={(slug) => saveRule.mutate({ ...r, category: slug || null })}
                    placeholder="—"
                    allowEmpty
                    className="rounded border border-slate-200 bg-white px-1 py-0.5 text-xs"
                  />
                </td>
                <td className="px-3 py-2 text-right">
                  <button
                    onClick={() => deleteRule.mutate(r.id)}
                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    aria-label="Excluir regra"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rules.length === 0 && <p className="p-6 text-center text-sm text-slate-500">Nenhuma regra cadastrada.</p>}
      </Card>
    </div>
  );
}
