import { createFileRoute } from "@tanstack/react-router";
import { LedgerDashboard } from "@/components/ledger/LedgerDashboard";

export const Route = createFileRoute("/_authenticated/")({
  head: () => ({
    meta: [
      { title: "Dashboard — Meu Acessor" },
      {
        name: "description",
        content: "Quanto você tem, quanto entrou, quanto saiu e para onde foi o seu dinheiro no mês.",
      },
      { property: "og:title", content: "Dashboard — Meu Acessor" },
      {
        property: "og:description",
        content: "Quanto você tem, quanto entrou, quanto saiu e para onde foi o seu dinheiro no mês.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: LedgerDashboard,
});
