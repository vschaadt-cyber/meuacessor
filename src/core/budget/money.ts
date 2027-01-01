/** Somas em centavos para não acumular erro de ponto flutuante. */
export const cents = (v: number): number => Math.round(v * 100);
export const round2 = (v: number): number => cents(v) / 100;
export const sum = <T>(list: T[], value: (item: T) => number): number =>
  list.reduce((s, item) => s + cents(value(item)), 0) / 100;

export function normalizeText(s: string | null | undefined): string {
  return (s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .trim();
}
