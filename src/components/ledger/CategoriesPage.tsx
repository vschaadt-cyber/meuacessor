import { useMemo, useState } from "react";
import { Archive, ArchiveRestore, ChevronDown, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Card, Money } from "./Money";
import { CategoryDialog } from "./CategoryDialog";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useCategories, useCategoryMutations } from "@/hooks/useCategories";
import { GROUP_LABEL, GROUP_ORDER, categoryIcon, type CategoryKind, type LedgerCategory } from "@/core/ledger/categories";
import { computeSpending } from "@/core/ledger/spending";
import { currentMonth, monthLabel, useLedger } from "@/hooks/useLedger";
import { fmtBRL } from "@/core/format";
import { cn } from "@/lib/utils";

export function CategoriesPage() {
  const { categories, isLoading } = useCategories();
  const { data } = useLedger();
  const { setActive, remove } = useCategoryMutations();
  const [kind, setKind] = useState<CategoryKind>("expense");
  const [editing, setEditing] = useState<LedgerCategory | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [removing, setRemoving] = useState<LedgerCategory | null>(null);
  const [moveTo, setMoveTo] = useState("");

  const month = currentMonth();
  const spending = useMemo(
    () => computeSpending(data.entries, data.accounts, categories, month, "all"),
    [data.entries, data.accounts, categories, month],
  );
  const spentBySlug = useMemo(
    () => new Map(spending.byCategory.map((c) => [c.slug, c.total])),
    [spending],
  );
  const incomeBySlug = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of data.entries) {
      if (e.superseded || e.flow !== "income" || e.date.slice(0, 7) !== month) continue;
      m.set(e.category, (m.get(e.category) ?? 0) + e.amount);
    }
    return m;
  }, [data.entries, month]);

  const usageCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of data.entries) m.set(e.category, (m.get(e.category) ?? 0) + 1);
    return m;
  }, [data.entries]);

  const ofKind = categories.filter((c) => c.kind === kind);
  const active = ofKind.filter((c) => c.active);
  const archived = ofKind.filter((c) => !c.active);

  const openNew = () => {
    setEditing(null);
    setDialogOpen(true);
  };

  const confirmRemove = async () => {
    if (!removing) return;
    const inUse = usageCount.get(removing.slug) ?? 0;
    if (inUse > 0 && !moveTo) {
      toast.error("Escolha para onde mover os lançamentos");
      return;
    }
    try {
      await remove.mutateAsync({ id: removing.id, slug: removing.slug, moveTo: moveTo || null });
      toast.success(`"${removing.label}" excluída`);
      setRemoving(null);
      setMoveTo("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível excluir");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shadow-sm">
          {(["expense", "income"] as CategoryKind[]).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKind(k)}
              className={cn(
                "rounded-md px-4 py-1.5 text-sm font-medium text-slate-600 transition",
                kind === k ? "bg-slate-900 text-white" : "hover:bg-slate-100",
              )}
            >
              {k === "expense" ? "Gastos" : "Receitas"}
            </button>
          ))}
        </div>
        <Button onClick={openNew} className="gap-1.5">
          <Plus className="h-4 w-4" /> Nova categoria
        </Button>
      </div>

      <p className="text-xs text-slate-500">
        Totais de <span className="capitalize">{monthLabel(month)}</span>
      </p>

      {isLoading && <p className="text-sm text-slate-500">Carregando categorias…</p>}

      {GROUP_ORDER.map((g) => {
        const list = active.filter((c) => c.group_key === g);
        if (list.length === 0) return null;
        return (
          <Card key={g} className="space-y-1 p-0">
            <p className="px-4 pt-4 text-xs font-semibold uppercase tracking-wide text-slate-500">{GROUP_LABEL[g]}</p>
            <ul className="divide-y divide-slate-100">
              {list.map((c) => (
                <CategoryRow
                  key={c.id}
                  category={c}
                  total={kind === "expense" ? (spentBySlug.get(c.slug) ?? 0) : (incomeBySlug.get(c.slug) ?? 0)}
                  onEdit={() => {
                    setEditing(c);
                    setDialogOpen(true);
                  }}
                  onArchive={() => setActive.mutate({ id: c.id, active: false })}
                  onDelete={() => {
                    setRemoving(c);
                    setMoveTo("");
                  }}
                />
              ))}
            </ul>
          </Card>
        );
      })}

      {archived.length > 0 && (
        <Card className="p-0">
          <button
            type="button"
            onClick={() => setArchivedOpen((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-3 text-sm font-medium text-slate-600"
          >
            <span>Arquivadas ({archived.length})</span>
            <ChevronDown className={cn("h-4 w-4 transition", archivedOpen && "rotate-180")} />
          </button>
          {archivedOpen && (
            <ul className="divide-y divide-slate-100 border-t border-slate-100">
              {archived.map((c) => {
                const Icon = categoryIcon(c.icon);
                return (
                  <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <span className="flex items-center gap-2 text-sm text-slate-500">
                      <Icon className="h-4 w-4" style={{ color: c.color }} />
                      {c.label}
                    </span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => setActive.mutate({ id: c.id, active: true })}
                        className="rounded p-1.5 text-slate-500 hover:bg-slate-100"
                        aria-label="Reativar"
                        title="Reativar"
                      >
                        <ArchiveRestore className="h-4 w-4" />
                      </button>
                      {!c.is_system && (
                        <button
                          type="button"
                          onClick={() => {
                            setRemoving(c);
                            setMoveTo("");
                          }}
                          className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          aria-label="Excluir"
                          title="Excluir"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}

      <CategoryDialog open={dialogOpen} onOpenChange={setDialogOpen} category={editing} defaultKind={kind} />

      <AlertDialog open={Boolean(removing)} onOpenChange={(v) => !v && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir "{removing?.label}"?</AlertDialogTitle>
            <AlertDialogDescription>
              {(usageCount.get(removing?.slug ?? "") ?? 0) > 0
                ? `Existem ${usageCount.get(removing?.slug ?? "")} lançamentos nesta categoria. Escolha para onde movê-los antes de excluir.`
                : "Esta categoria não está em uso e pode ser excluída."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {(usageCount.get(removing?.slug ?? "") ?? 0) > 0 && (
            <select
              value={moveTo}
              onChange={(e) => setMoveTo(e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm"
            >
              <option value="">Mover lançamentos para…</option>
              {categories
                .filter((c) => c.active && c.kind === (removing?.kind ?? "expense") && c.slug !== removing?.slug)
                .map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.label}
                  </option>
                ))}
            </select>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); void confirmRemove(); }}>Excluir</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function CategoryRow({
  category,
  total,
  onEdit,
  onArchive,
  onDelete,
}: {
  category: LedgerCategory;
  total: number;
  onEdit: () => void;
  onArchive: () => void;
  onDelete: () => void;
}) {
  const Icon = categoryIcon(category.icon);
  const budget = category.monthly_budget;
  const pct = budget && budget > 0 ? Math.min(100, (total / budget) * 100) : null;

  return (
    <li className="flex items-center justify-between gap-3 px-4 py-3">
      <div className="flex min-w-0 items-center gap-3">
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
          style={{ background: `${category.color}1a`, color: category.color }}
        >
          <Icon className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-slate-800">
            {category.label}
            {!category.counts_as_spending && (
              <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">não conta como gasto</span>
            )}
          </p>
          {budget ? (
            <div className="mt-1 w-40">
              <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${pct ?? 0}%`, background: total > budget ? "#ef4444" : category.color }}
                />
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">orçamento {fmtBRL(budget)}</p>
            </div>
          ) : (
            <p className="text-[11px] text-slate-400">sem orçamento</p>
          )}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Money value={total} className="mr-2 text-sm text-slate-700" />
        <button type="button" onClick={onEdit} className="rounded p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Editar" title="Editar">
          <Pencil className="h-4 w-4" />
        </button>
        <button type="button" onClick={onArchive} className="rounded p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Arquivar" title="Arquivar">
          <Archive className="h-4 w-4" />
        </button>
        {!category.is_system && (
          <button
            type="button"
            onClick={onDelete}
            className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
            aria-label="Excluir"
            title="Excluir"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>
    </li>
  );
}
