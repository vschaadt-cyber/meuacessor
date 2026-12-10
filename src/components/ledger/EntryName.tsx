import { entryDisplay, type DisplayInput } from "@/core/ledger/display";

/** Nome do lançamento já limpo, com selo de PIX quando aplicável. */
export function EntryName({ entry, className = "" }: { entry: DisplayInput; className?: string }) {
  const d = entryDisplay(entry);
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`} title={d.title}>
      {d.isPix && (
        <span aria-label="PIX" role="img" className="text-teal-600">
          ◆
        </span>
      )}
      <span>{d.label}</span>
      {d.direction && (
        <span
          className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
            d.direction === "Recebido" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
          }`}
        >
          {d.direction}
        </span>
      )}
    </span>
  );
}
