import { useState } from "react";
import { CategoryDialog } from "./CategoryDialog";
import { useCategories } from "@/hooks/useCategories";
import type { CategoryKind } from "@/core/ledger/categories";

const NEW = "__new__";

/**
 * Seletor de categoria: lista só categorias ativas do tipo certo
 * e oferece "+ Nova categoria" abrindo o mesmo cadastro.
 */
export function CategorySelect({
  value,
  onChange,
  kind = "expense",
  placeholder,
  className,
  allowEmpty = false,
  label,
}: {
  value: string;
  onChange: (slug: string) => void;
  kind?: CategoryKind;
  placeholder?: string;
  className?: string;
  allowEmpty?: boolean;
  /** Nome para leitor de tela, quando não há <label> em volta. */
  label?: string;
}) {
  const { options, resolve } = useCategories();
  const [open, setOpen] = useState(false);
  const list = options(kind);
  const current = value ? resolve(value) : null;
  const missing = Boolean(value) && !list.some((c) => c.slug === value);

  return (
    <>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => {
          if (e.target.value === NEW) return setOpen(true);
          onChange(e.target.value);
        }}
        className={className ?? "h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-700"}
      >
        {(allowEmpty || !value) && <option value="">{placeholder ?? "Todas as categorias"}</option>}
        {missing && current && <option value={value}>{current.label}</option>}
        {list.map((c) => (
          <option key={c.slug} value={c.slug}>
            {c.label}
          </option>
        ))}
        <option value={NEW}>+ Nova categoria</option>
      </select>
      <CategoryDialog open={open} onOpenChange={setOpen} defaultKind={kind} onSaved={onChange} />
    </>
  );
}
