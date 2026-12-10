export const fmtBRL = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export const fmtBRLCompact = (n: number) =>
  n >= 1000
    ? `R$ ${(n / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}k`
    : fmtBRL(n);

const WEEKDAY = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
export const fmtDate = (iso: string) => {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  const wd = WEEKDAY[d.getDay()];
  const md = d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
  return `${wd}, ${md}`;
};

export const fmtDateLong = (d: Date) =>
  d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" });

export const pct = (n: number) =>
  `${n > 0 ? "+" : ""}${n.toFixed(1)}%`;
