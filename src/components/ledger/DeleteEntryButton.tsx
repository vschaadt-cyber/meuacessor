import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteManualEntry } from "@/functions/entries.functions";

/** Só lançamentos manuais podem ser excluídos. */
export function DeleteEntryButton({ id, onDeleted }: { id: string; onDeleted?: () => void }) {
  const qc = useQueryClient();
  const deleteFn = useServerFn(deleteManualEntry);

  const del = useMutation({
    mutationFn: () => deleteFn({ data: { id } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["ledger"] });
      qc.invalidateQueries({ queryKey: ["budget"] });
      toast.success("Lançamento excluído");
      onDeleted?.();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Falha ao excluir"),
  });

  return (
    <button
      type="button"
      aria-label="Excluir lançamento"
      disabled={del.isPending}
      onClick={() => {
        if (confirm("Excluir este lançamento?")) del.mutate();
      }}
      className="inline-flex h-11 w-11 items-center justify-center text-slate-500 transition md:h-8 md:w-8 hover:text-rose-600 disabled:opacity-50"
    >
      <Trash2 className="h-5 w-5 md:h-4 md:w-4" />
    </button>
  );
}
