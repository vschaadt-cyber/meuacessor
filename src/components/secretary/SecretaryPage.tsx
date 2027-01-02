import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ledger/Money";
import { LoadError, Loading } from "@/components/budget/shared";
import {
  groupItems,
  type LifeArea,
  type LifeItem,
} from "@/core/secretary/agenda";
import { todayLocal } from "@/core/budget/time";
import { useLifeItems } from "@/hooks/useSecretary";
import { cn } from "@/lib/utils";
import { ItemDialog } from "./ItemDialog";
import { ItemRow } from "./ItemRow";

const FILTERS: [LifeArea | "tudo", string][] = [
  ["tudo", "Tudo"],
  ["pessoal", "Pessoal"],
  ["trabalho", "Trabalho"],
];

export function SecretaryPage({
  adding,
  onAdding,
}: {
  adding: boolean;
  onAdding: (open: boolean) => void;
}) {
  const q = useLifeItems();
  const [area, setArea] = useState<LifeArea | "tudo">("tudo");
  const [editing, setEditing] = useState<LifeItem | null>(null);
  const today = todayLocal();
  const all = q.data ?? [];
  const groups = groupItems(
    all.filter((i) => area === "tudo" || i.area === area),
    today,
  );

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div role="group" aria-label="Mostrar" className="flex gap-1">
          {FILTERS.map(([key, text]) => (
            <button
              key={key}
              type="button"
              aria-pressed={area === key}
              onClick={() => setArea(key)}
              className={cn(
                "h-10 rounded-full px-3 text-xs font-medium transition",
                area === key
                  ? "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200",
              )}
            >
              {text}
            </button>
          ))}
        </div>
        <Button
          onClick={() => onAdding(true)}
          className="h-10 shrink-0 rounded-full"
        >
          <Plus /> Anotar
        </Button>
      </div>

      {q.isLoading && <Loading text="Abrindo sua agenda…" />}
      {q.isError && (
        <LoadError
          text="Não consegui abrir sua agenda."
          onRetry={() => q.refetch()}
        />
      )}
      {q.data && groups.length === 0 && (
        <Card>
          <p className="text-sm font-medium text-slate-900">
            {all.length === 0 ? "Nada pendente." : "Nada nesta área."}
          </p>
          <p className="mt-1 text-sm text-slate-500">
            Toque em Anotar, ou peça ao Claude: “veja meu WhatsApp e anote o que
            eu preciso resolver”.
          </p>
        </Card>
      )}
      {groups.map((g) => (
        <Card key={g.key} className="py-3 sm:py-4">
          <h2
            className={cn(
              "text-sm font-semibold",
              g.key === "atrasado" ? "text-rose-600" : "text-slate-900",
            )}
          >
            {g.title}{" "}
            <span className="font-normal text-slate-500">{g.items.length}</span>
          </h2>
          <ul className="-mx-2 mt-1 divide-y divide-slate-100">
            {g.items.map((i) => (
              <ItemRow
                key={`${i.kind}:${i.id}`}
                item={i}
                today={today}
                onEdit={() => setEditing(i)}
              />
            ))}
          </ul>
        </Card>
      ))}

      {adding && (
        <ItemDialog
          area={area === "tudo" ? "pessoal" : area}
          onClose={() => onAdding(false)}
        />
      )}
      {editing && (
        <ItemDialog
          key={editing.id}
          item={editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
