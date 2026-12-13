import { createFileRoute } from "@tanstack/react-router";
import { CategoriesPage } from "@/components/ledger/CategoriesPage";

const description = "Crie, edite e organize as categorias de gastos e receitas, com cor, ícone e orçamento mensal.";

export const Route = createFileRoute("/_authenticated/categorias")({
  head: () => ({
    meta: [
      { title: "Categorias — Meu Acessor" },
      { name: "description", content: description },
      { property: "og:title", content: "Categorias — Meu Acessor" },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CategoriesPage,
});
