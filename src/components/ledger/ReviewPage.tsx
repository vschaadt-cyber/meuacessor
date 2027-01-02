import { useState } from "react";
import { Banknote, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LoadError, Loading, dayMonth } from "@/components/budget/shared";
import { useCategories } from "@/hooks/useCategories";
import {
  useFinanceHelperMutations,
  useReviewGroups,
} from "@/hooks/useFinanceHelper";
import { ENTITIES, ENTITY_IDS } from "@/core/entities";
import type { EntityId } from "@/core/ledger/types";
import type { ReviewGroup } from "@/core/ledger/review";
import { fmtBRL } from "@/core/format";
import { CategorySelect } from "./CategorySelect";
import { Card } from "./Money";

const PAGE = 15;

/** Gastos sem categoria, juntos por pessoa ou loja, do maior para o menor. */
export function ReviewPage() {
  const { data, isLoading, refetch } = useReviewGroups();
  const [shown, setShown] = useState(PAGE);
  if (isLoading) return <Loading text="Procurando gastos sem categoria…" />;
  if (!data)
    return (
      <LoadError
        text="Não consegui carregar os gastos."
        onRetry={() => refetch()}
      />
    );
  if (data.length === 0)
    return (
      <Card>
        <p className="text-sm text-slate-700">
          Tudo classificado. Nenhum gasto dos últimos 6 meses está sem
          categoria.
        </p>
      </Card>
    );
  const total = data.reduce((s, g) => s + g.total, 0);
  return (
    <div className="mx-auto max-w-2xl space-y-3">
      <p className="text-sm text-slate-600">
        <strong className="text-slate-900">{fmtBRL(total)}</strong> dos últimos
        6 meses sem categoria. Comece pelos maiores: sua escolha vale para todos
        os gastos do grupo e para os próximos iguais.
      </p>
      {data.slice(0, shown).map((g) => (
        <GroupCard key={g.ids[0]} group={g} />
      ))}
      {data.length > shown && (
        <Button
          variant="outline"
          className="w-full"
          onClick={() => setShown(shown + PAGE)}
        >
          Ver mais {Math.min(PAGE, data.length - shown)} de{" "}
          {data.length - shown}
        </Button>
      )}
    </div>
  );
}

function GroupCard({ group: g }: { group: ReviewGroup }) {
  const { resolve } = useCategories();
  const { saveGroup, dismissWithdrawal } = useFinanceHelperMutations();
  const [category, setCategory] = useState(g.suggestion ?? "");
  const [entity, setEntity] = useState<EntityId>("pessoal");
  const [name, setName] = useState("");
  const busy = saveGroup.isPending || dismissWithdrawal.isPending;
  const cash = g.kind === "saque";
  return (
    <Card className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 truncate text-sm font-semibold text-slate-900">
            {cash && <Banknote className="h-4 w-4 shrink-0 text-slate-500" />}
            {g.named ? g.name : "O banco não disse para quem foi"}
          </p>
          <p className="text-xs text-slate-500">
            {g.count === 1
              ? dayMonth(g.lastDate)
              : `${g.count} vezes, a última em ${dayMonth(g.lastDate)}`}
          </p>
        </div>
        <p className="shrink-0 text-base font-semibold tabular-nums text-slate-900">
          {fmtBRL(g.total)}
        </p>
      </div>
      {cash && (
        <p className="text-xs text-slate-600">
          Saque não conta como gasto. Se você gastou, diga em quê.
        </p>
      )}
      {!g.named && (
        <Input
          aria-label="Para quem foi"
          placeholder="Para quem foi? (opcional)"
          maxLength={160}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      )}
      <div className="grid grid-cols-2 gap-2">
        <CategorySelect
          value={category}
          onChange={setCategory}
          placeholder="Categoria"
          className="h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-700"
        />
        <select
          aria-label="De quem é o gasto"
          value={entity}
          onChange={(e) => setEntity(e.target.value as EntityId)}
          className="h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-700"
        >
          {ENTITY_IDS.map((id) => (
            <option key={id} value={id}>
              {ENTITIES[id].label}
            </option>
          ))}
        </select>
      </div>
      <div className="flex gap-2">
        <Button
          className="h-10 flex-1"
          disabled={!category || busy}
          onClick={() =>
            saveGroup.mutate({
              ids: g.ids,
              key: g.key,
              category,
              entity,
              name: name || null,
              asExpense: cash,
            })
          }
        >
          <Check />{" "}
          {g.suggestion && category === g.suggestion
            ? `É ${resolve(category).label}`
            : "Salvar"}
        </Button>
        {cash && (
          <Button
            variant="outline"
            className="h-10"
            disabled={busy}
            onClick={() => dismissWithdrawal.mutate(g.ids)}
          >
            Não foi gasto
          </Button>
        )}
      </div>
    </Card>
  );
}
