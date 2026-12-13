import { createFileRoute } from "@tanstack/react-router";
import { SpendingPage } from "@/components/ledger/SpendingPage";

const description = "Quanto você consumiu no mês por categoria, grupo e estabelecimento, incluindo compras no cartão.";

export const Route = createFileRoute("/_authenticated/gastos")({
  head: () => ({
    meta: [
      { title: "Gastos — Meu Acessor" },
      { name: "description", content: description },
      { property: "og:title", content: "Gastos — Meu Acessor" },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SpendingPage,
});
