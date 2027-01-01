import { currentMonth } from "@/hooks/useLedger";

/** Mês corrente e os anteriores, do mais novo para o mais velho. */
export function lastMonths(count: number): string[] {
  const [y, m] = currentMonth().split("-").map(Number);
  return Array.from({ length: count }, (_, i) =>
    new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7),
  );
}
