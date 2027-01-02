import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Card, SectionTitle } from "@/components/ledger/Money";
import {
  useCeilingPlan,
  useFinanceHelperMutations,
} from "@/hooks/useFinanceHelper";
import { fmtBRL } from "@/core/format";

/** Só aparece enquanto houver categoria com gasto e sem teto. */
export function SuggestedCeilings() {
  const { data } = useCeilingPlan();
  const { applyCeilings } = useFinanceHelperMutations();
  const rows = data?.rows.filter((r) => r.current == null) ?? [];
  if (!data || rows.length === 0) return null;
  const total = data.suggestedTotal + data.unclassified;
  return (
    <section>
      <SectionTitle
        title="Tetos sugeridos"
        hint={`Pelo que você costuma gastar (${data.months.length === 1 ? "último mês" : `últimos ${data.months.length} meses`}).`}
      />
      <Card>
        <p className="text-sm text-slate-700">
          Seu mês típico custa <strong>{fmtBRL(data.typicalTotal)}</strong> e o
          seu limite é {fmtBRL(data.limit)}.
          {total > data.limit &&
            " Mesmo com corte no estilo de vida, a soma não cabe no limite: vale rever o limite ou um gasto grande."}
        </p>
        <ul className="mt-3 divide-y divide-slate-100">
          {rows.map((r) => (
            <li
              key={r.category_id}
              className="flex items-center justify-between gap-3 py-2 text-sm"
            >
              <span className="min-w-0 truncate text-slate-700">{r.label}</span>
              <span className="shrink-0 text-right tabular-nums">
                <span className="text-xs text-slate-500">
                  gasta {fmtBRL(r.typical)}
                </span>{" "}
                <strong className="ml-2 text-slate-900">
                  {fmtBRL(r.suggested)}
                </strong>
              </span>
            </li>
          ))}
        </ul>
        {data.unclassified >= 50 && (
          <p className="mt-2 text-xs text-slate-500">
            Outros {fmtBRL(data.unclassified)} por mês estão sem categoria.{" "}
            <Link
              to="/arrumar"
              className="font-medium text-slate-900 underline"
            >
              Classificar antes
            </Link>{" "}
            deixa a sugestão melhor.
          </p>
        )}
        <Button
          className="mt-3 h-10 w-full"
          disabled={applyCeilings.isPending}
          onClick={() =>
            applyCeilings.mutate(
              rows.map((r) => ({
                category_id: r.category_id,
                monthly_budget: r.suggested,
              })),
            )
          }
        >
          Usar estes tetos
        </Button>
      </Card>
    </section>
  );
}
