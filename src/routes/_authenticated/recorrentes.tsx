import { createFileRoute } from "@tanstack/react-router";
import { RecurringPage } from "@/components/ledger/RecurringPage";

export const Route = createFileRoute("/_authenticated/recorrentes")({
  head: () => ({
    meta: [
      { title: "Recorrentes — Meu Acessor" },
      { name: "description", content: "Lembretes de contas fixas mensais, com valor, vencimento e conciliação." },
      { property: "og:title", content: "Recorrentes — Meu Acessor" },
      { property: "og:description", content: "Lembretes de contas fixas mensais, com valor, vencimento e conciliação." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => (
    <div className="mx-auto max-w-3xl">
      <RecurringPage />
    </div>
  ),
});
