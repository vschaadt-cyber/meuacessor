import { fmtBRL } from "@/core/format";
import { cn } from "@/lib/utils";

export function Money({
  value,
  className,
  signed = false,
  muted = false,
}: {
  value: number;
  className?: string;
  signed?: boolean;
  muted?: boolean;
}) {
  const tone = muted
    ? "text-slate-500"
    : signed
      ? value > 0
        ? "text-emerald-600"
        : value < 0
          ? "text-rose-600"
          : "text-slate-600"
      : "";
  return (
    <span className={cn("tabular-nums", tone, className)}>
      {signed && value > 0 ? "+" : ""}
      {fmtBRL(value)}
    </span>
  );
}

export function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm transition-shadow duration-200 hover:shadow-md sm:p-5",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function SectionTitle({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="mb-3">
      <h2 className="text-base font-semibold tracking-tight text-slate-900">{title}</h2>
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  );
}
