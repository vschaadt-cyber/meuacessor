import { monthLabel } from "@/hooks/useLedger";
import { cn } from "@/lib/utils";

export function MonthPicker({
  months,
  value,
  onChange,
  className,
}: {
  months: string[];
  value: string;
  onChange: (m: string) => void;
  className?: string;
}) {
  return (
    <select
      aria-label="Mês"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cn(
        "h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-800",
        className,
      )}
    >
      {months.map((m) => (
        <option key={m} value={m}>
          {monthLabel(m)}
        </option>
      ))}
    </select>
  );
}
