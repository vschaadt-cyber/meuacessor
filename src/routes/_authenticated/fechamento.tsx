import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ClosePage } from "@/components/budget/ClosePage";
import { lastMonths } from "@/components/budget/months";

export const Route = createFileRoute("/_authenticated/fechamento")({
  validateSearch: (search: Record<string, unknown>): { mes?: string } => ({
    mes:
      typeof search["mes"] === "string" &&
      /^\d{4}-(0[1-9]|1[0-2])$/.test(search["mes"])
        ? search["mes"]
        : undefined,
  }),
  head: () => ({ meta: [{ title: "Fechamento do mês — Meu Acessor" }] }),
  component: FechamentoPage,
});

function FechamentoPage() {
  const { mes } = Route.useSearch();
  const navigate = useNavigate();
  // Na primeira semana, o que interessa é o mês que acabou.
  const [current, previous] = lastMonths(2);
  const month = mes ?? (new Date().getDate() <= 7 ? previous : current);
  return (
    <ClosePage
      month={month}
      onMonth={(m) => navigate({ to: "/fechamento", search: { mes: m } })}
    />
  );
}
