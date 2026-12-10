import { createFileRoute } from "@tanstack/react-router";
import { RulesPage } from "@/components/ledger/RulesPage";

export const Route = createFileRoute("/_authenticated/regras")({
  head: () => ({
    meta: [
      { title: "Regras — Finança" },
      { name: "description", content: "Regras que classificam automaticamente seus lançamentos por entidade e categoria." },
      { property: "og:title", content: "Regras — Finança" },
      { property: "og:description", content: "Regras que classificam automaticamente seus lançamentos por entidade e categoria." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RulesPage,
});
