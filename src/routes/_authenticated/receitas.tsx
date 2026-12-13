import { createFileRoute } from "@tanstack/react-router";
import { IncomePage } from "@/components/ledger/IncomePage";

export const Route = createFileRoute("/_authenticated/receitas")({
  head: () => ({
    meta: [
      { title: "Receitas — Meu Acessor" },
      { name: "description", content: "Todo o dinheiro que entrou nas contas no mês, com destaque para o salário." },
      { property: "og:title", content: "Receitas — Meu Acessor" },
      { property: "og:description", content: "Todo o dinheiro que entrou nas contas no mês, com destaque para o salário." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: IncomePage,
});
