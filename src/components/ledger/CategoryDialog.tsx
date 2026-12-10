import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import {
  CATEGORY_ICON_NAMES,
  CATEGORY_PALETTE,
  GROUP_LABEL,
  GROUP_ORDER,
  categoryIcon,
  slugify,
  type CategoryGroup,
  type CategoryKind,
  type LedgerCategory,
} from "@/core/ledger/categories";
import { useCategoryMutations } from "@/hooks/useCategories";

export interface CategoryDialogProps {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  category?: LedgerCategory | null;
  defaultKind?: CategoryKind;
  /** Recebe o slug salvo (útil para aplicar a categoria recém-criada a um lançamento). */
  onSaved?: (slug: string) => void;
}

export function CategoryDialog({ open, onOpenChange, category, defaultKind = "expense", onSaved }: CategoryDialogProps) {
  const { save } = useCategoryMutations();
  const [label, setLabel] = useState("");
  const [kind, setKind] = useState<CategoryKind>(defaultKind);
  const [group, setGroup] = useState<CategoryGroup>("estilo_vida");
  const [color, setColor] = useState(CATEGORY_PALETTE[0]);
  const [icon, setIcon] = useState("ShoppingBag");
  const [budget, setBudget] = useState("");
  const [counts, setCounts] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setLabel(category?.label ?? "");
    setKind(category?.kind ?? defaultKind);
    setGroup(category?.group_key ?? (defaultKind === "income" ? "outros" : "estilo_vida"));
    setColor(category?.color ?? CATEGORY_PALETTE[0]);
    setIcon(category?.icon ?? "ShoppingBag");
    setBudget(category?.monthly_budget != null ? String(category.monthly_budget) : "");
    setCounts(category?.counts_as_spending ?? true);
  }, [open, category, defaultKind]);

  const slugPreview = useMemo(() => (category ? category.slug : slugify(label)), [category, label]);

  const submit = async () => {
    const name = label.trim();
    if (!name) return setError("Informe um nome");
    const parsedBudget = budget.trim() ? Number(budget.replace(",", ".")) : null;
    if (parsedBudget != null && (!Number.isFinite(parsedBudget) || parsedBudget <= 0)) {
      return setError("Orçamento inválido");
    }
    try {
      const res = await save.mutateAsync({
        id: category?.id,
        label: name,
        kind,
        group_key: group,
        color,
        icon,
        monthly_budget: parsedBudget,
        counts_as_spending: counts,
      });
      toast.success(category ? "Categoria atualizada" : `Categoria "${name}" criada`);
      onOpenChange(false);
      if (res?.slug) onSaved?.(res.slug);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível salvar");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{category ? "Editar categoria" : "Nova categoria"}</DialogTitle>
          <DialogDescription>
            {category ? "Ajuste como esta categoria aparece nos seus relatórios." : "Crie uma categoria do seu jeito."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid gap-1.5">
            <Label htmlFor="cat-label">Nome</Label>
            <Input
              id="cat-label"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Ex.: Pet, Viagem, Academia"
              onKeyDown={(e) => e.key === "Enter" && submit()}
            />
            {slugPreview && <p className="text-[11px] text-slate-400">identificador: {slugPreview}</p>}
          </div>

          <div className="grid gap-1.5 sm:grid-cols-2 sm:gap-3">
            <div className="grid gap-1.5">
              <Label>Tipo</Label>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as CategoryKind)}
                disabled={Boolean(category)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm disabled:opacity-60"
              >
                <option value="expense">Gasto</option>
                <option value="income">Receita</option>
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label>Grupo</Label>
              <select
                value={group}
                onChange={(e) => setGroup(e.target.value as CategoryGroup)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm"
              >
                {GROUP_ORDER.map((g) => (
                  <option key={g} value={g}>
                    {GROUP_LABEL[g]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-1.5">
            <Label>Cor</Label>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORY_PALETTE.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  style={{ background: c }}
                  aria-label={c}
                  className={cn("h-7 w-7 rounded-full ring-offset-2 transition", color === c && "ring-2 ring-slate-900")}
                />
              ))}
            </div>
          </div>

          <div className="grid gap-1.5">
            <Label>Ícone</Label>
            <div className="grid grid-cols-8 gap-1.5">
              {CATEGORY_ICON_NAMES.map((name) => {
                const Icon = categoryIcon(name);
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => setIcon(name)}
                    aria-label={name}
                    className={cn(
                      "flex h-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition hover:bg-slate-50",
                      icon === name && "border-slate-900 bg-slate-900 text-white hover:bg-slate-900",
                    )}
                  >
                    <Icon className="h-4 w-4" />
                  </button>
                );
              })}
            </div>
          </div>

          {kind === "expense" && (
            <>
              <div className="grid gap-1.5">
                <Label htmlFor="cat-budget">Orçamento mensal (opcional)</Label>
                <Input
                  id="cat-budget"
                  inputMode="decimal"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  placeholder="Ex.: 1200"
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
                <div>
                  <p className="text-sm font-medium text-slate-800">Conta como gasto</p>
                  <p className="text-xs text-slate-500">Desligue para estornos e ajustes que não são consumo.</p>
                </div>
                <Switch checked={counts} onCheckedChange={setCounts} />
              </div>
            </>
          )}

          {error && <p className="text-sm text-rose-600">{error}</p>}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button onClick={submit} disabled={save.isPending}>
            {save.isPending ? "Salvando…" : "Salvar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
