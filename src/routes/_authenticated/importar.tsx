import { createFileRoute } from "@tanstack/react-router";
import { ImportPage } from "@/components/ledger/ImportPage";

export const Route = createFileRoute("/_authenticated/importar")({
  head: () => ({
    meta: [
      { title: "Importar — Finança" },
      { name: "description", content: "Sincronize bancos conectados e importe faturas de cartão em PDF." },
      { property: "og:title", content: "Importar — Finança" },
      { property: "og:description", content: "Sincronize bancos conectados e importe faturas de cartão em PDF." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => <ImportPage />,
});
