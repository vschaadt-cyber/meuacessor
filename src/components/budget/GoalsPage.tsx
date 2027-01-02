import { useMemo, useState, type FormEvent } from "react";
import { Card, SectionTitle } from "@/components/ledger/Money";
import { MonthPicker } from "@/components/ledger/MonthPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  useBudgetAccounts,
  useBudgetMutations,
  useBudgetSettings,
  useSavings,
} from "@/hooks/useBudget";
import { useCategories } from "@/hooks/useCategories";
import { currentMonth } from "@/hooks/useLedger";
import type { BudgetSettings } from "@/core/budget/types";
import { categoryIcon, type LedgerCategory } from "@/core/ledger/categories";
import { displayAccountName } from "@/core/ledger/cash";
import { fmtBRL } from "@/core/format";
import { cn } from "@/lib/utils";
import { SaveDialog } from "./SaveDialog";
import { SuggestedCeilings } from "./SuggestedCeilings";
import { dayMonth, LoadError, Loading, moneyText, parseMoney } from "./shared";
import { lastMonths } from "./months";

export function GoalsPage() {
  const settings = useBudgetSettings();
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {settings.isLoading ? (
        <Loading text="Carregando suas metas…" />
      ) : !settings.data ? (
        <LoadError
          text="Não consegui carregar suas metas."
          onRetry={() => settings.refetch()}
        />
      ) : (
        <SettingsForm settings={settings.data} />
      )}
      <Savings />
      <SuggestedCeilings />
      <CategoryCeilings />
      <Accounts />
    </div>
  );
}

const VALUES = [
  ["spending_limit", "Limite de gasto no mês"],
  ["savings_goal", "Meta para guardar no mês"],
  ["monthly_income", "Quanto você ganha no mês"],
] as const;

function SettingsForm({ settings }: { settings: BudgetSettings }) {
  const { saveSettings } = useBudgetMutations();
  const accounts = useBudgetAccounts();
  const [text, setText] = useState({
    spending_limit: moneyText(settings.spending_limit),
    savings_goal: moneyText(settings.savings_goal),
    monthly_income: moneyText(settings.monthly_income),
    salary_min_amount: moneyText(settings.salary_min_amount),
  });
  const [account, setAccount] = useState(settings.salary_account_id ?? "");
  const [match, setMatch] = useState(settings.salary_match ?? "");
  const [sync, setSync] = useState(settings.sync_enabled);
  const [hour, setHour] = useState(settings.sync_hour);
  const [error, setError] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    const income = parseMoney(text.monthly_income);
    const limit = parseMoney(text.spending_limit);
    const goal = parseMoney(text.savings_goal);
    const min = parseMoney(text.salary_min_amount);
    if (
      income == null ||
      limit == null ||
      goal == null ||
      min == null ||
      income < 0 ||
      goal < 0 ||
      min < 0 ||
      limit <= 0
    ) {
      setError(
        "Confira os valores: use só números, e o limite precisa ser maior que zero.",
      );
      return;
    }
    setError(null);
    saveSettings.mutate({
      monthly_income: income,
      spending_limit: limit,
      savings_goal: goal,
      salary_min_amount: min,
      salary_account_id: account || null,
      salary_match: match.trim() || null,
      sync_enabled: sync,
      sync_hour: hour,
    });
  }

  const field = (key: keyof typeof text, label: string) => (
    <div key={key} className="space-y-1">
      <Label htmlFor={key}>{label}</Label>
      <div className="flex items-center gap-2">
        <span className="text-sm text-slate-500">R$</span>
        <Input
          id={key}
          inputMode="decimal"
          value={text[key]}
          onChange={(e) => setText({ ...text, [key]: e.target.value })}
        />
      </div>
    </div>
  );

  return (
    <section>
      <SectionTitle title="Valores" />
      <Card>
        <form onSubmit={submit} className="space-y-3">
          {VALUES.map(([key, label]) => field(key, label))}
          <details className="rounded-xl border border-slate-200 px-3 py-2">
            <summary className="cursor-pointer text-sm font-medium text-slate-700">
              Salário e atualização dos bancos
            </summary>
            <div className="mt-3 space-y-3 pb-1">
              <div className="space-y-1">
                <Label htmlFor="salary-account">O salário cai em</Label>
                <select
                  id="salary-account"
                  value={account}
                  onChange={(e) => setAccount(e.target.value)}
                  className="h-9 w-full rounded-md border border-slate-200 bg-white px-2 text-sm"
                >
                  <option value="">Qualquer conta Sicoob</option>
                  {(accounts.data ?? [])
                    .filter((a) => a.kind !== "card")
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {displayAccountName(a.name)}
                      </option>
                    ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="salary-match">
                  Quem paga o salário (como aparece no extrato)
                </Label>
                <Input
                  id="salary-match"
                  value={match}
                  onChange={(e) => setMatch(e.target.value)}
                />
                <p className="text-xs text-slate-500">
                  Se o salário chega por TED ou transferência, escreva um pedaço do nome de quem paga,
                  como aparece no extrato. Sem isso o aviso de guardar não aparece.
                </p>
              </div>
              {field("salary_min_amount", "Só conta como salário a partir de")}
              <label className="flex items-center justify-between gap-3 text-sm text-slate-700">
                Atualizar os bancos todo dia
                <Switch checked={sync} onCheckedChange={setSync} />
              </label>
              {sync && (
                <div className="flex items-center justify-between gap-3">
                  <Label htmlFor="sync-hour">A partir de que horas</Label>
                  <select
                    id="sync-hour"
                    value={hour}
                    onChange={(e) => setHour(Number(e.target.value))}
                    className="h-9 rounded-md border border-slate-200 bg-white px-2 text-sm"
                  >
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>
                        {h}h
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </details>
          {error && (
            <p className="text-sm text-rose-600" role="alert">
              {error}
            </p>
          )}
          <Button
            type="submit"
            className="h-10 w-full"
            disabled={saveSettings.isPending}
          >
            {saveSettings.isPending ? "Salvando…" : "Salvar"}
          </Button>
        </form>
      </Card>
    </section>
  );
}

function Savings() {
  const months = useMemo(() => lastMonths(12), []);
  const [month, setMonth] = useState(currentMonth());
  const q = useSavings(month);
  const { undoSaving } = useBudgetMutations();
  const [dialog, setDialog] = useState<"save" | "withdraw" | null>(null);
  const rows = (q.data ?? []).filter((s) => s.status === "confirmed");
  const total = rows.reduce((sum, s) => sum + s.amount, 0);

  return (
    <section>
      <SectionTitle title="Dinheiro guardado" />
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <MonthPicker months={months} value={month} onChange={setMonth} />
          <p className="text-lg font-semibold tabular-nums text-slate-900">
            {fmtBRL(total)}
          </p>
        </div>
        {q.isLoading ? (
          <p className="mt-3 text-sm text-slate-500">Carregando…</p>
        ) : q.isError ? (
          <p className="mt-3 text-sm text-rose-600">
            Não consegui carregar.{" "}
            <button
              type="button"
              className="underline"
              onClick={() => q.refetch()}
            >
              Tentar de novo
            </button>
          </p>
        ) : rows.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">Nada anotado neste mês.</p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-100">
            {rows.map((s) => (
              <li key={s.id} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-slate-800">
                    {s.note || (s.amount < 0 ? "Retirada" : "Guardado")}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {dayMonth(s.date)} ·{" "}
                    {s.origin === "auto"
                      ? "visto no extrato"
                      : "anotado por você"}
                  </p>
                </div>
                <span
                  className={cn(
                    "text-sm font-semibold tabular-nums",
                    s.amount < 0 && "text-rose-600",
                  )}
                >
                  {fmtBRL(s.amount)}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={undoSaving.isPending}
                  onClick={() => undoSaving.mutate(s.id)}
                >
                  Desfazer
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button onClick={() => setDialog("save")}>Já guardei</Button>
          <Button variant="outline" onClick={() => setDialog("withdraw")}>
            Retirei
          </Button>
        </div>
      </Card>
      {dialog && (
        <SaveDialog
          withdraw={dialog === "withdraw"}
          onClose={() => setDialog(null)}
        />
      )}
    </section>
  );
}

function CategoryCeilings() {
  const q = useCategories();
  const list = q.categories
    .filter((c) => c.active && c.kind === "expense" && c.counts_as_spending)
    .sort(
      (a, b) =>
        Number(b.slug === "restaurantes") - Number(a.slug === "restaurantes"),
    );
  return (
    <section>
      <SectionTitle
        title="Teto por categoria"
        hint="Deixe vazio para não ter teto."
      />
      <Card>
        {q.isLoading ? (
          <p className="text-sm text-slate-500">Carregando…</p>
        ) : q.isError || !q.data ? (
          <p className="text-sm text-rose-600">
            Não consegui carregar.{" "}
            <button
              type="button"
              className="underline"
              onClick={() => q.refetch()}
            >
              Tentar de novo
            </button>
          </p>
        ) : list.length === 0 ? (
          <p className="text-sm text-slate-500">Nenhuma categoria de gasto.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {list.map((c) => (
              <CeilingInput key={`${c.id}:${c.monthly_budget}`} category={c} />
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}

/** Salva sozinho ao sair do campo (ou com Enter). */
function CeilingInput({ category: c }: { category: LedgerCategory }) {
  const { setCategoryBudget } = useBudgetMutations();
  const [text, setText] = useState(moneyText(c.monthly_budget));
  const Icon = categoryIcon(c.icon);

  function commit() {
    const value = text.trim() ? parseMoney(text) : null;
    // Zero, negativo ou texto inválido: volta ao que estava.
    if (text.trim() && (value == null || value <= 0))
      return setText(moneyText(c.monthly_budget));
    if (value !== c.monthly_budget)
      setCategoryBudget.mutate({ category_id: c.id, monthly_budget: value });
  }

  return (
    <li
      className={cn(
        "flex items-center gap-2 py-2",
        c.slug === "restaurantes" && "font-semibold",
      )}
    >
      <Icon className="h-4 w-4 shrink-0" style={{ color: c.color }} />
      <label
        htmlFor={`teto-${c.id}`}
        className="min-w-0 flex-1 truncate text-sm text-slate-700"
      >
        {c.label}
      </label>
      <span className="text-xs text-slate-400">R$</span>
      <Input
        id={`teto-${c.id}`}
        inputMode="decimal"
        placeholder="sem teto"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        className="w-28 text-right"
      />
    </li>
  );
}

function Accounts() {
  const q = useBudgetAccounts();
  const { setAccountInBudget } = useBudgetMutations();
  return (
    <section>
      <SectionTitle
        title="O que entra no orçamento"
        hint="Desligue as contas e cartões que não são gasto seu."
      />
      <Card>
        {q.isLoading ? (
          <p className="text-sm text-slate-500">Carregando…</p>
        ) : !q.data ? (
          <p className="text-sm text-rose-600">
            Não consegui carregar.{" "}
            <button
              type="button"
              className="underline"
              onClick={() => q.refetch()}
            >
              Tentar de novo
            </button>
          </p>
        ) : q.data.length === 0 ? (
          <p className="text-sm text-slate-500">Nenhuma conta ainda.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {q.data.map((a) => (
              <li key={a.id}>
                <label className="flex items-center justify-between gap-3 py-2.5">
                  <span className="min-w-0">
                    <span className="block truncate text-sm text-slate-800">
                      {displayAccountName(a.name)}
                    </span>
                    <span className="block text-[11px] text-slate-500">
                      {a.kind === "card" ? "Cartão" : "Conta"}
                      {!a.in_personal_budget && " · fora do orçamento"}
                    </span>
                  </span>
                  <Switch
                    checked={a.in_personal_budget}
                    disabled={setAccountInBudget.isPending}
                    onCheckedChange={(v) =>
                      setAccountInBudget.mutate({
                        id: a.id,
                        in_personal_budget: v,
                      })
                    }
                  />
                </label>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}
