import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  createLifeItem,
  deleteReminder,
  getLifeItems,
  patchLifeItem,
  type LifeFields,
} from "@/functions/secretary.functions";
import type { LifeItem, LifeStatus } from "@/core/secretary/agenda";

const KEY = ["secretary"];
const fail = (e: unknown) =>
  toast.error(
    e instanceof Error && e.message
      ? e.message
      : "Não deu certo. Tente de novo.",
  );

export function useLifeItems() {
  const fn = useServerFn(getLifeItems);
  // O Claude anota por fora: confere sempre ao abrir.
  return useQuery({ queryKey: KEY, queryFn: () => fn(), staleTime: 0 });
}

export function useLifeMutations() {
  const qc = useQueryClient();
  const createFn = useServerFn(createLifeItem);
  const patchFn = useServerFn(patchLifeItem);
  const removeFn = useServerFn(deleteReminder);
  const refresh = () => qc.invalidateQueries({ queryKey: KEY });

  const save = useMutation({
    mutationFn: async ({ id, fields }: { id?: string; fields: LifeFields }) => {
      if (id) await patchFn({ data: { id, ...fields } });
      else return (await createFn({ data: fields })).created;
      return true;
    },
    onSuccess: (created, { id }) => {
      if (id) toast.success("Alterações salvas");
      else if (created) toast.success("Anotado");
      else toast.info("Isso já estava anotado");
      return refresh();
    },
    onError: fail,
  });

  const close = useMutation({
    mutationFn: async ({
      item,
      status,
    }: {
      item: LifeItem;
      status: LifeStatus;
    }) => {
      if (item.kind === "lembrete") await removeFn({ data: { id: item.id } });
      else await patchFn({ data: { id: item.id, status } });
    },
    onSuccess: (_r, { item, status }) => {
      if (item.kind === "lembrete") {
        toast.success("Lembrete removido");
        qc.invalidateQueries({ queryKey: ["budget"] });
      } else if (status !== "open") {
        toast.success(status === "done" ? "Feito" : "Descartado", {
          duration: 8000,
          actionButtonStyle: { height: 40, paddingInline: 14 },
          action: {
            label: "Desfazer",
            onClick: () => close.mutate({ item, status: "open" }),
          },
        });
      }
      return refresh();
    },
    onError: fail,
  });

  return { save, close };
}
