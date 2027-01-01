import { Card } from "@/components/ledger/Money";
import { Button } from "@/components/ui/button";
import type { AlertLevel } from "@/core/budget/types";
import { cn } from "@/lib/utils";

/** "1.234,56", "1234.5" ou "8.000" -> número. null quando não dá para entender. */
export function parseMoney(text: string): number | null {
  let t = text.replace(/[R$\s]/g, "");
  if (!t) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

export const moneyText = (n: number | null | undefined) =>
  n == null
    ? ""
    : n.toLocaleString("pt-BR", {
        maximumFractionDigits: 2,
        useGrouping: false,
      });

/** "2027-01-05" -> "05/01" */
export const dayMonth = (iso: string) =>
  `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export function Bar({
  pct,
  level,
  color,
}: {
  pct: number;
  level: AlertLevel | null;
  color?: string;
}) {
  const tone =
    level === 100 ? "bg-rose-500" : level ? "bg-amber-500" : "bg-emerald-500";
  return (
    <div className="h-2 overflow-hidden rounded-full bg-slate-100">
      <div
        className={cn("h-full rounded-full", tone)}
        style={{
          width: `${Math.min(100, Math.max(0, pct))}%`,
          background: level ? undefined : color,
        }}
      />
    </div>
  );
}

export function Loading({ text }: { text: string }) {
  return (
    <Card>
      <p className="text-sm text-slate-500" role="status">
        {text}
      </p>
    </Card>
  );
}

export function LoadError({
  text,
  onRetry,
}: {
  text: string;
  onRetry: () => void;
}) {
  return (
    <Card className="flex flex-wrap items-center justify-between gap-2 border-rose-200 bg-rose-50/60">
      <p className="text-sm text-rose-800" role="alert">
        {text}
      </p>
      <Button size="sm" variant="outline" onClick={onRetry}>
        Tentar de novo
      </Button>
    </Card>
  );
}
