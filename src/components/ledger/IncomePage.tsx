import { useMemo, useState } from "react";
import { Card, SectionTitle } from "./Money";
import { MonthPicker } from "./MonthPicker";
import { availableMonths, currentMonth, monthOf, useLedger } from "@/hooks/useLedger";
import { fmtBRL } from "@/core/format";
import { EntryName } from "./EntryName";

export function IncomePage() {
  const { data, isLoading } = useLedger();
  const months = useMemo(() => availableMonths(data.entries), [data.entries]);
  const [month, setMonth] = useState(currentMonth());
  const accMap = useMemo(() => new Map(data.accounts.map((a) => [a.id, a])), [data.accounts]);

  const rows = useMemo(
    () => data.entries.filter((e) => e.flow === "income" && monthOf(e) === month).sort((a, b) => b.date.localeCompare(a.date)),
    [data.entries, month],
  );
  const total = rows.reduce((s, e) => s + e.amount, 0);

  // Salário: maiores créditos do mesmo dia na conta corrente
  const byDay = useMemo(() => {
    const m = new Map<string, number>();
    rows.forEach((e) => m.set(e.date, (m.get(e.date) ?? 0) + e.amount));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [rows]);
  const salaryDay = byDay[0];

  if (isLoading) return <p className="text-sm text-slate-500">Carregando…</p>;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs text-slate-500">Entrou no mês</p>
          <p className="text-2xl font-bold text-emerald-600">{fmtBRL(total)}</p>
        </div>
        <MonthPicker months={months} value={month} onChange={setMonth} />
      </div>

      {salaryDay && (
        <Card className="border-emerald-200 bg-emerald-50/60">
          <p className="text-sm text-emerald-900">
            O maior recebimento foi em{" "}
            <strong>{new Date(`${salaryDay[0]}T12:00:00`).toLocaleDateString("pt-BR")}</strong>, somando{" "}
            <strong>{fmtBRL(salaryDay[1])}</strong> — provavelmente seu salário.
          </p>
        </Card>
      )}

      <Card className="p-0">
        <div className="p-4 pb-0">
          <SectionTitle title="Tudo que entrou" hint="apenas dinheiro que realmente chegou nas contas" />
        </div>
        <table className="w-full text-sm">
          <tbody>
            {rows.map((e) => (
              <tr key={e.id} className="border-t border-slate-100">
                <td className="whitespace-nowrap px-4 py-2 text-slate-500">
                  {new Date(`${e.date}T12:00:00`).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}
                </td>
                <td className="px-4 py-2 text-slate-800"><EntryName entry={e} /></td>
                <td className="px-4 py-2 text-slate-500">{accMap.get(e.account_id)?.name}</td>
                <td className="px-4 py-2 text-right font-medium tabular-nums text-emerald-600">{fmtBRL(e.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="p-6 text-center text-sm text-slate-500">Nenhuma entrada neste mês.</p>}
      </Card>
    </div>
  );
}
