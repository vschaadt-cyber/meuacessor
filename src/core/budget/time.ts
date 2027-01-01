/**
 * Datas do orçamento. "Hoje" e hora sempre em America/Sao_Paulo (o contêiner roda em UTC).
 * O resto é aritmética de calendário sobre texto "AAAA-MM-DD" / "AAAA-MM", sem fuso.
 */
import type {
  BudgetTimeZone,
  ISODate,
  LocalHour,
  Month,
  TodayLocal,
} from "./types";

const TIME_ZONE: BudgetTimeZone = "America/Sao_Paulo";

const formatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  hourCycle: "h23",
});

function parts(now: Date): Record<string, string> {
  return Object.fromEntries(
    formatter.formatToParts(now).map((p) => [p.type, p.value]),
  );
}

export const todayLocal: TodayLocal = (now = new Date()) => {
  const p = parts(now);
  return `${p.year}-${p.month}-${p.day}`;
};

export const localHour: LocalHour = (now = new Date()) =>
  Number(parts(now).hour);

export const monthOf = (date: ISODate): Month => date.slice(0, 7);
export const dayOf = (date: ISODate): number => Number(date.slice(8, 10));

export function daysInMonth(month: Month): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function addMonthsToMonth(month: Month, n: number): Month {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/** Dia que não existe no mês de destino vira o último dia (31/01 + 1 = 28/02). */
export function addMonthsToDate(date: ISODate, n: number): ISODate {
  const month = addMonthsToMonth(monthOf(date), n);
  return dateInMonth(month, dayOf(date));
}

export function dateInMonth(month: Month, day: number): ISODate {
  return `${month}-${String(Math.min(day, daysInMonth(month))).padStart(2, "0")}`;
}

/** Quantos meses de `from` até `to`. */
export function monthDiff(from: Month, to: Month): number {
  const [fy, fm] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  return (ty - fy) * 12 + (tm - fm);
}

/** Quantos dias de `from` até `to` (negativo se `to` for anterior). */
export function dayDiff(from: ISODate, to: ISODate): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      86_400_000,
  );
}
