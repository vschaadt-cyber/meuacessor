import { createFileRoute } from "@tanstack/react-router";
import { CardsPage } from "@/components/ledger/CardsPage";

export const Route = createFileRoute("/_authenticated/cartoes")({
  head: () => ({
    meta: [
      { title: "Cartões — Meu Acessor" },
      { name: "description", content: "Fatura atual, limite disponível e gastos de cada cartão de crédito." },
      { property: "og:title", content: "Cartões — Meu Acessor" },
      { property: "og:description", content: "Fatura atual, limite disponível e gastos de cada cartão de crédito." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CardsPage,
});
