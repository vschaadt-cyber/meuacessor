/** Exportação do mês para planilha (Excel em pt-BR). */
import { categoryOf, indexCategories } from "../ledger/categories";
import { planMonth } from "./forecast";
import type { CsvCell, MonthCsvRows, ToCsv } from "./types";

const HEADER = [
  "Data",
  "Descrição",
  "Categoria",
  "Conta",
  "Parcela",
  "Valor",
  "Situação",
];

export const monthCsvRows: MonthCsvRows = (data, month) => {
  const plan = planMonth(data, month);
  const index = indexCategories(data.categories);
  const accounts = new Map(data.accounts.map((a) => [a.id, a.name]));
  const entries = new Map(data.entries.map((e) => [e.id, e]));
  const label = (slug: string) => categoryOf(slug, index).label;
  const row = (
    date: string,
    description: string,
    category: string,
    account: string | null,
    installment: string | null,
    amount: number,
    status: string,
  ): CsvCell[] => [
    { date },
    description,
    label(category),
    account,
    installment,
    amount,
    status,
  ];

  const rows = [
    ...plan.realized.map(({ entry: e, date, amount, category }) =>
      row(
        date,
        e.description,
        category,
        accounts.get(e.account_id) ?? null,
        (e.total_installments ?? 0) > 1
          ? `${e.installment_number}/${e.total_installments}`
          : null,
        amount,
        "Realizado",
      ),
    ),
    ...plan.paidOutside.map((p) =>
      row(
        p.date,
        p.recurring.description,
        p.recurring.category,
        p.accountId ? (accounts.get(p.accountId) ?? null) : "Dinheiro",
        null,
        p.amount,
        "Realizado",
      ),
    ),
    ...plan.commitments.map((c) => {
      const e = c.kind === "recurring" ? undefined : entries.get(c.ref_id);
      return row(
        c.date,
        c.description,
        c.category,
        e ? (accounts.get(e.account_id) ?? null) : null,
        null,
        c.amount,
        "Previsto",
      );
    }),
  ];
  const time = (r: CsvCell[]) => (r[0] as { date: string }).date;
  rows.sort((a, b) => time(a).localeCompare(time(b)));
  return [HEADER, ...rows];
};

function cell(value: CsvCell): string {
  if (value === null) return "";
  if (typeof value === "number")
    return Number.isFinite(value) ? value.toFixed(2).replace(".", ",") : "";
  if (typeof value === "object")
    return value.date.split("-").reverse().join("/");
  // Texto que a planilha leria como fórmula ganha apóstrofo.
  const safe = /^\s*[=+\-@＝＋－＠]|^[\t\r\n]/.test(value)
    ? `'${value}`
    : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export const toCsv: ToCsv = (rows) =>
  "\uFEFF" + rows.map((r) => r.map(cell).join(";") + "\r\n").join("");
