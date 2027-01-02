import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import type { ReviewGroup } from "@/core/ledger/review";
import type { EntityId } from "@/core/ledger/types";
import {
  applyCeilings,
  dismissWithdrawal,
  getCashOutlook,
  getCeilingPlan,
  getReviewGroups,
  saveReviewGroup,
} from "@/functions/finance-helper.functions";

type GroupChoice = Pick<ReviewGroup, "ids" | "key"> & {
  category: string;
  entity: EntityId;
  name: string | null;
  asExpense: boolean;
};

// Chaves dentro de "budget": marcar conta paga ou sincronizar já atualiza tudo junto.
export function useCashOutlook() {
  const fn = useServerFn(getCashOutlook);
  return useQuery({
    queryKey: ["budget", "outlook"],
    queryFn: () => fn(),
    staleTime: 0,
  });
}

export function useReviewGroups() {
  const fn = useServerFn(getReviewGroups);
  return useQuery({ queryKey: ["budget", "review"], queryFn: () => fn() });
}

export function useCeilingPlan() {
  const fn = useServerFn(getCeilingPlan);
  return useQuery({
    queryKey: ["budget", "ceiling-plan"],
    queryFn: () => fn(),
  });
}

export function useFinanceHelperMutations() {
  const qc = useQueryClient();
  const refresh = (...keys: string[]) =>
    Promise.all(keys.map((k) => qc.invalidateQueries({ queryKey: [k] })));
  const saveFn = useServerFn(saveReviewGroup);
  const dismissFn = useServerFn(dismissWithdrawal);
  const ceilingsFn = useServerFn(applyCeilings);
  const fail = () => toast.error("Não consegui salvar. Tente de novo.");
  return {
    saveGroup: useMutation({
      mutationFn: (data: GroupChoice) => saveFn({ data }),
      onSuccess: () => refresh("budget", "ledger"),
      onError: fail,
    }),
    dismissWithdrawal: useMutation({
      mutationFn: (ids: string[]) => dismissFn({ data: { ids } }),
      onSuccess: () => refresh("budget"),
      onError: fail,
    }),
    applyCeilings: useMutation({
      mutationFn: (
        ceilings: { category_id: string; monthly_budget: number }[],
      ) => ceilingsFn({ data: { ceilings } }),
      onSuccess: async () => {
        await refresh("budget", "categories");
        toast.success("Tetos salvos. Você pode ajustar cada um.");
      },
      onError: fail,
    }),
  };
}
