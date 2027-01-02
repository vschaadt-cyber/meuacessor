import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, SlidersHorizontal, X } from "lucide-react";
import { Card } from "./Money";
import { monthOf, useLedger, useLedgerMutations, availableMonths, latestMonthWithEntries, monthLabel } from "@/hooks/useLedger";
import { ENTITIES } from "@/core/entities";
import { useCategories } from "@/hooks/useCategories";
import { CategorySelect } from "./CategorySelect";
import { fmtBRL } from "@/core/format";
import { FLOW_LABEL, type EntityId, type Flow, type LedgerEntry } from "@/core/ledger/types";
import { entryDisplay } from "@/core/ledger/display";
import { displayAccountName } from "@/core/ledger/cash";
import { categoryIcon } from "@/core/ledger/categories";
import { todayISO } from "@/core/ledger/spending";
import { groupByDay, inAndOut, isResult, matchesQuick, QUICK_FILTERS, type QuickFilter } from "@/core/ledger/statement";
import { Button } from "@/components/ui/button";
import { EntrySheet } from "./EntrySheet";
import { NewEntryDialog } from "./NewEntryDialog";
import { DeleteEntryButton } from "./DeleteEntryButton";

const FLOWS: Flow[] = ["expense", "income", "transfer", "card_payment", "investment"];

function norm(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export function StatementPage({
  initialAccount,
  initialQuick = "tudo",
  initialMonth,
}: {
  initialAccount?: string;
  initialQuick?: QuickFilter;
  initialMonth?: string;
}) {
  const { data, isLoading } = useLedger();
  const { updateEntry } = useLedgerMutations();
  const { expense: expenseCategories, resolve } = useCategories();

  const [account, setAccount] = useState(initialAccount ?? "");
  const [pickedMonth, setMonth] = useState<string | null>(initialMonth ?? null);
  const [quick, setQuick] = useState<QuickFilter>(initialQuick);
  const [moreFilters, setMoreFilters] = useState(false);
  const [editing, setEditing] = useState<LedgerEntry | null>(null);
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
      .filter((e) => matchesQuick(e, accMap.get(e.account_id)?.kind, quick))
      .filter((e) => !term || norm(`${e.description} ${e.description_raw ?? ""}`).includes(term))
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 800);
  }, [data.entries, account, month, entity, category, flow, status, q, quick, accMap]);

  const sum = rows.reduce((s, e) => s + e.amount, 0);
  const totals = useMemo(() => inAndOut(rows), [rows]);
  const days = useMemo(() => groupByDay(rows), [rows]);
  const extra = [account, entity, category, flow, status].filter(Boolean).length;
  const filtered = extra > 0 || quick !== "tudo" || q.trim() !== "";
  const clear = () => {
    setAccount("");
    setEntity("");
    setCategory("");
    setFlow("");
    setStatus("");
    setQuick("tudo");
    setQ("");
  };
  // As setas andam pelos meses que existem, do mais novo para o mais velho.
  const at = months.indexOf(month);
  const older = at >= 0 ? months[at + 1] : undefined;
  const newer = at > 0 ? months[at - 1] : undefined;

  if (isLoading) return <p className="text-sm text-slate-500">Carregando seu extrato…</p>;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center md:flex-none">
          <MonthArrow label="Mês anterior" disabled={!older} onClick={() => older && setMonth(older)}>
            <ChevronLeft className="h-5 w-5" />
          </MonthArrow>
          <select
            aria-label="Mês"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="h-11 min-w-0 flex-1 appearance-none rounded-lg bg-transparent text-center font-semibold text-slate-900 md:w-44"
          >
            {!months.includes(month) && month && <option value={month}>{monthLabel(month)}</option>}
            {months.map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)}
              </option>
            ))}
            <option value="">Todo o período</option>
          </select>
          <MonthArrow label="Próximo mês" disabled={!newer} onClick={() => newer && setMonth(newer)}>
            <ChevronRight className="h-5 w-5" />
          </MonthArrow>
        </div>
        <div className="ml-auto hidden md:block">
          <NewEntryDialog accounts={accounts} />
        </div>
      </div>

      <div className="flex gap-2">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar por nome"
          aria-label="Buscar por nome"
          className="h-11 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3.5 text-sm"
        />
        <button
          type="button"
          aria-expanded={moreFilters}
          onClick={() => setMoreFilters(!moreFilters)}
          className="inline-flex h-11 shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-800"
        >
          <SlidersHorizontal className="h-4 w-4" /> Filtros{extra > 0 && ` (${extra})`}
        </button>
      </div>

      {moreFilters && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <Select
            value={account}
            onChange={setAccount}
            placeholder="Todas as contas e cartões"
            options={accounts.map((a) => [a.id, `${displayAccountName(a.name)}${a.kind === "card" ? ", cartão" : ""}`])}
          />
          <Select
            value={entity}
            onChange={setEntity}
            placeholder="Pessoal e empresas"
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
            placeholder="Conferidos e a conferir"
            options={[
              ["review", "A conferir"],
              ["classified", "Conferidos"],
            ]}
          />
        </div>
      )}

      {account && (
        <button
          type="button"
          onClick={() => setAccount("")}
          aria-label="Tirar o filtro de conta"
          className="inline-flex h-11 items-center gap-2 rounded-full bg-slate-200 px-4 text-sm font-medium text-slate-900"
        >
          Só {displayAccountName(accMap.get(account)?.name)}
          {accMap.get(account)?.kind === "card" && " cartão"} <X className="h-4 w-4" />
        </button>
      )}

      <div role="group" aria-label="Filtros rápidos" className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        {QUICK_FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={quick === f.id}
            onClick={() => setQuick(f.id)}
            className={`h-10 shrink-0 rounded-full px-4 text-sm font-medium ${
              quick === f.id ? "bg-slate-900 text-white" : "bg-white text-slate-700"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {rows.length > 0 && (
        <p className="px-1 text-sm text-slate-600">
          {totals.in || totals.out ? (
            <>
              Entrou <strong className="figure text-emerald-700">{fmtBRL(totals.in)}</strong> e saiu{" "}
              <strong className="figure text-slate-900">{fmtBRL(totals.out)}</strong>
            </>
          ) : (
            <>
              Soma <strong className="figure text-slate-900">{fmtBRL(sum)}</strong>
            </>
          )}{" "}
          em {rows.length} {rows.length === 1 ? "lançamento" : "lançamentos"}
        </p>
      )}

      {rows.length === 0 && (
        <div className="rounded-2xl bg-white p-6 text-center">
          <p className="text-base text-slate-800">
            {filtered ? "Nada encontrado com esses filtros" : "Nenhum lançamento"}
            {month ? ` em ${monthLabel(month)}.` : "."}
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {filtered && (
              <Button variant="outline" className="h-11 rounded-full" onClick={clear}>
                Limpar filtros
              </Button>
            )}
            {month && (
              <Button variant="outline" className="h-11 rounded-full" onClick={() => setMonth("")}>
                Ver todo o período
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Celular: por dia, e o toque abre a edição. */}
      <div className="space-y-5 md:hidden">
        {days.map((d) => (
          <section key={d.date}>
            <h2 className="px-1 pb-1.5 text-sm font-semibold text-slate-600">{dayLabel(d.date)}</h2>
            <ul className="divide-y divide-slate-100 rounded-2xl bg-white">
              {d.rows.map((e) => {
                const view = entryDisplay(e);
                const cat = resolve(e.category);
                const Icon = categoryIcon(cat.icon);
                const acc = accMap.get(e.account_id);
                return (
                  <li key={e.id}>
                    <button
                      type="button"
                      onClick={() => setEditing(e)}
                      className="flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-left active:bg-slate-50"
                    >
                      <Icon className="h-5 w-5 shrink-0" style={{ color: cat.color }} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-base text-slate-900">{view.name}</span>
                        <span className="block truncate text-sm text-slate-500">
                          {[
                            view.isPix && "Pix",
                            acc && `${displayAccountName(acc.name)}${acc.kind === "card" ? " cartão" : ""}`,
                            e.installment_number && `${e.installment_number}/${e.total_installments}`,
                            !isResult(e) && FLOW_LABEL[e.flow],
                          ]
                            .filter(Boolean)
                            .join(", ")}
                        </span>
                        {e.status === "review" && (
                          <span className="block text-sm font-medium text-amber-800">A conferir</span>
                        )}
                      </span>
                      <span
                        className={`figure shrink-0 text-base font-semibold ${
                          !isResult(e) ? "text-slate-500" : e.amount > 0 ? "text-emerald-700" : "text-slate-900"
                        }`}
                      >
                        {e.amount > 0 ? "+" : ""}
                        {fmtBRL(e.amount)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      {editing && <EntrySheet key={editing.id} entry={editing} onClose={() => setEditing(null)} />}

      {rows.length > 0 && (
      <Card className="hidden overflow-x-auto p-0 sm:p-0 md:block">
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
                      {e.status === "review" && <span className="text-amber-600">a conferir</span>}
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
      </Card>
      )}
    </div>
  );
}

function dayLabel(iso: string) {
  const today = todayISO();
  const d = new Date(`${iso}T12:00:00`);
  const text = d.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  if (iso === today) return `Hoje, ${text}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function MonthArrow({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-800 disabled:opacity-25"
    >
      {children}
    </button>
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
      aria-label={placeholder}
      className="h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800"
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
