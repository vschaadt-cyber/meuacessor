import type { EntityId } from "./ledger/types";

export const ENTITIES: Record<
  EntityId,
  { label: string; dot: string; chip: string; chipText: string; ring: string }
> = {
  pessoal: {
    label: "Pessoal",
    dot: "bg-slate-400",
    chip: "bg-slate-100 hover:bg-slate-200",
    chipText: "text-slate-700",
    ring: "ring-slate-300",
  },
  archer: {
    label: "Archer",
    dot: "bg-indigo-500",
    chip: "bg-indigo-50 hover:bg-indigo-100",
    chipText: "text-indigo-700",
    ring: "ring-indigo-300",
  },
  luminare: {
    label: "Luminare",
    dot: "bg-violet-500",
    chip: "bg-violet-50 hover:bg-violet-100",
    chipText: "text-violet-700",
    ring: "ring-violet-300",
  },
};

export const ENTITY_IDS = Object.keys(ENTITIES) as EntityId[];
