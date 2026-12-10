import { useCallback, useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  getCategories,
  saveCategory,
  setCategoryActive,
  deleteCategory,
  moveEntriesToCategory,
} from "@/functions/categories.functions";
import {
  FALLBACK_CATEGORIES,
  categoryOf,
  indexCategories,
  sortCategories,
  type CategoryKind,
  type LedgerCategory,
} from "@/core/ledger/categories";

export function useCategories() {
  const fetchCategories = useServerFn(getCategories);
  const q = useQuery({
    queryKey: ["categories"],
    queryFn: () => fetchCategories(),
    staleTime: 60_000,
  });

  const all = useMemo(
    () => sortCategories(q.data && q.data.length > 0 ? q.data : FALLBACK_CATEGORIES),
    [q.data],
  );
  const index = useMemo(() => indexCategories(all), [all]);
  const resolve = useCallback((slug: string | null | undefined) => categoryOf(slug, index), [index]);
  const options = useCallback(
    (kind: CategoryKind = "expense") => all.filter((c) => c.active && c.kind === kind),
    [all],
  );

  return {
    ...q,
    categories: all,
    index,
    resolve,
    options,
    expense: useMemo(() => all.filter((c) => c.active && c.kind === "expense"), [all]),
    income: useMemo(() => all.filter((c) => c.active && c.kind === "income"), [all]),
  };
}

export type UseCategories = ReturnType<typeof useCategories>;

export function useCategoryMutations() {
  const qc = useQueryClient();
  const invalidate = useCallback(() => {
    qc.invalidateQueries({ queryKey: ["categories"] });
    qc.invalidateQueries({ queryKey: ["ledger"] });
  }, [qc]);

  const saveFn = useServerFn(saveCategory);
  const activeFn = useServerFn(setCategoryActive);
  const deleteFn = useServerFn(deleteCategory);
  const moveFn = useServerFn(moveEntriesToCategory);

  return {
    save: useMutation({
      mutationFn: (v: Parameters<typeof saveCategory>[0]["data"]) => saveFn({ data: v }),
      onSuccess: invalidate,
    }),
    setActive: useMutation({
      mutationFn: (v: { id: string; active: boolean }) => activeFn({ data: v }),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: (v: { id: string; slug: string; moveTo?: string | null }) => deleteFn({ data: v }),
      onSuccess: invalidate,
    }),
    move: useMutation({
      mutationFn: (v: { from: string; to: string }) => moveFn({ data: v }),
      onSuccess: invalidate,
    }),
  };
}

export type { LedgerCategory };
