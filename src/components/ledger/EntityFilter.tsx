import { ENTITIES } from "@/core/entities";
import { cn } from "@/lib/utils";
import type { EntityId } from "@/core/ledger/types";

export type EntityValue = EntityId | "all";

const ORDER: EntityValue[] = ["pessoal", "luminare", "archer", "all"];

export function EntityFilter({
  value,
  onChange,
  className,
}: {
  value: EntityValue;
  onChange: (v: EntityValue) => void;
  className?: string;
}) {
  return (
    <div className={cn("inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shadow-sm", className)}>
      {ORDER.map((id) => (
        <button
          key={id}
          type="button"
          onClick={() => onChange(id)}
          className={cn(
            "rounded-md px-3 py-1.5 text-xs font-medium text-slate-600 transition",
            value === id ? "bg-slate-900 text-white" : "hover:bg-slate-100",
          )}
        >
          {id === "all" ? "Todas" : ENTITIES[id as EntityId].label}
        </button>
      ))}
    </div>
  );
}
