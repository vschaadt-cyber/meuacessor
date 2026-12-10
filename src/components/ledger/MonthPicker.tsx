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
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cn(
        "h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium capitalize text-slate-700 shadow-sm",
        className,
      )}
    >
      {months.map((m) => (
        <option key={m} value={m} className="capitalize">
          {monthLabel(m)}
        </option>
      ))}
    </select>
  );
}
