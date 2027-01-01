import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  addSaving,
  dismissNotice,
  dismissSaving,
  exportMonthCsv,
  getBudgetOverview,
  getBudgetSettings,
  getMonthClose,
  listBudgetAccounts,
  listSavings,
  saveBudgetSettings,
  setAccountInBudget,
  setCategoryBudget,
} from "@/functions/budget.functions";
import { syncBank } from "@/functions/bank.functions";
import type { BudgetApi, Month } from "@/core/budget/types";

type Input<K extends keyof BudgetApi> = BudgetApi[K]["input"];

const fail = (fallback: string) => (e: unknown) =>
  toast.error(e instanceof Error && e.message ? e.message : fallback);

export function useBudgetOverview() {
  const fn = useServerFn(getBudgetOverview);
  return useQuery({
    queryKey: ["budget", "overview"],
    queryFn: () => fn({ data: {} }),
    // O resumo depende de lançamentos editados em outras telas: sempre confere ao abrir.
    staleTime: 0,
  });
}

export function useBudgetSettings() {
  const fn = useServerFn(getBudgetSettings);
  return useQuery({ queryKey: ["budget", "settings"], queryFn: () => fn() });
}

export function useBudgetAccounts() {
  const fn = useServerFn(listBudgetAccounts);
  return useQuery({ queryKey: ["budget", "accounts"], queryFn: () => fn() });
}

export function useSavings(month: Month) {
  const fn = useServerFn(listSavings);
  return useQuery({
    queryKey: ["budget", "savings", month],
    queryFn: () => fn({ data: { month } }),
  });
}

export function useMonthClose(month: Month) {
  const fn = useServerFn(getMonthClose);
  return useQuery({
    queryKey: ["budget", "close", month],
    queryFn: () => fn({ data: { month } }),
    staleTime: 0,
  });
}

export function useBudgetMutations() {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: ["budget"] });

  const settingsFn = useServerFn(saveBudgetSettings);
  const categoryFn = useServerFn(setCategoryBudget);
  const accountFn = useServerFn(setAccountInBudget);
  const addFn = useServerFn(addSaving);
  const undoFn = useServerFn(dismissSaving);
  const noticeFn = useServerFn(dismissNotice);
  const csvFn = useServerFn(exportMonthCsv);
  const syncFn = useServerFn(syncBank);

  return {
    saveSettings: useMutation({
      mutationFn: (data: Input<"saveBudgetSettings">) => settingsFn({ data }),
      onSuccess: () => {
        toast.success("Salvo.");
        return invalidate();
      },
      onError: fail("Não consegui salvar."),
    }),
    setCategoryBudget: useMutation({
      mutationFn: (data: Input<"setCategoryBudget">) => categoryFn({ data }),
      onSuccess: () => {
        toast.success("Teto salvo.");
        qc.invalidateQueries({ queryKey: ["categories"] });
        return invalidate();
      },
      onError: fail("Não consegui salvar o teto."),
    }),
    setAccountInBudget: useMutation({
      mutationFn: (data: Input<"setAccountInBudget">) => accountFn({ data }),
      onSuccess: invalidate,
      onError: fail("Não consegui mudar a conta."),
    }),
    addSaving: useMutation({
      mutationFn: (data: Input<"addSaving">) => addFn({ data }),
      onSuccess: (s) => {
        toast.success(
          s.amount < 0 ? "Retirada anotada." : "Anotado como guardado.",
        );
        return invalidate();
      },
      onError: fail("Não consegui anotar."),
    }),
    undoSaving: useMutation({
      mutationFn: (id: string) => undoFn({ data: { id } }),
      onSuccess: () => {
        toast.success("Desfeito.");
        return invalidate();
      },
      onError: fail("Não consegui desfazer."),
    }),
    dismissNotice: useMutation({
      mutationFn: (id: string) => noticeFn({ data: { id } }),
      onSuccess: invalidate,
      onError: fail("Não consegui dispensar o aviso."),
    }),
    exportCsv: useMutation({
      mutationFn: (month: Month) => csvFn({ data: { month } }),
      onSuccess: ({ filename, content }) => {
        const url = URL.createObjectURL(
          new Blob([content], { type: "text/csv;charset=utf-8" }),
        );
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      onError: fail("Não consegui gerar a planilha."),
    }),
    sync: useMutation({
      mutationFn: () => syncFn({ data: { refresh: true } }),
      onSuccess: () => {
        toast.success("Bancos atualizados.");
        qc.invalidateQueries({ queryKey: ["ledger"] });
        qc.invalidateQueries({ queryKey: ["month-bills"] });
      },
      onError: fail("Não consegui atualizar os bancos."),
      // Falha também muda o estado da sincronização.
      onSettled: invalidate,
    }),
  };
}
