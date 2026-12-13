import { createFileRoute } from "@tanstack/react-router";
import { StatementPage } from "@/components/ledger/StatementPage";

export const Route = createFileRoute("/_authenticated/extrato")({
  validateSearch: (search: Record<string, unknown>) => ({
    conta: typeof search['conta'] === "string" ? (search['conta'] as string) : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Movimentações — Meu Acessor" },
      { name: "description", content: "Todas as movimentações das contas e cartões, com filtros e classificação rápida." },
      { property: "og:title", content: "Extrato — Meu Acessor" },
      { property: "og:description", content: "Todas as movimentações das contas e cartões, com filtros e classificação rápida." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ExtratoPage,
});

function ExtratoPage() {
  const { conta } = Route.useSearch();
  return <StatementPage key={conta ?? "all"} initialAccount={conta} />;
}
