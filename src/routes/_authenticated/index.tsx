import { createFileRoute } from "@tanstack/react-router";
import { HomePage } from "@/components/ledger/HomePage";

const description = "Quanto você tem em cada banco, quanto deve nos cartões, Pix do mês e o que vence.";

export const Route = createFileRoute("/_authenticated/")({
  head: () => ({
    meta: [
      { title: "Início — Meu Acessor" },
      { name: "description", content: description },
      { property: "og:title", content: "Início — Meu Acessor" },
      { property: "og:description", content: description },
    ],
  }),
  component: HomePage,
});
