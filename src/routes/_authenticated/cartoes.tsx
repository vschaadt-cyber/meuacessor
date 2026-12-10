import { createFileRoute } from "@tanstack/react-router";
import { CardsPage } from "@/components/ledger/CardsPage";

export const Route = createFileRoute("/_authenticated/cartoes")({
  head: () => ({
    meta: [
      { title: "Cartões — Finança" },
      { name: "description", content: "Fatura atual, limite disponível e gastos de cada cartão de crédito." },
      { property: "og:title", content: "Cartões — Finança" },
      { property: "og:description", content: "Fatura atual, limite disponível e gastos de cada cartão de crédito." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CardsPage,
});
