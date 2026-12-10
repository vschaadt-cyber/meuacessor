import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteManualEntry } from "@/functions/entries.functions";

/** Só lançamentos manuais podem ser excluídos. */
export function DeleteEntryButton({ id }: { id: string }) {
  const qc = useQueryClient();
  const deleteFn = useServerFn(deleteManualEntry);

  const del = useMutation({
    mutationFn: () => deleteFn({ data: { id } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["ledger"] });
      toast.success("Lançamento excluído");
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
      className="text-slate-400 transition hover:text-rose-600 disabled:opacity-50"
    >
      <Trash2 className="h-3.5 w-3.5" />
    </button>
  );
}
