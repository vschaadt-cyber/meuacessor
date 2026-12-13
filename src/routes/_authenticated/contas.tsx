import { createFileRoute } from "@tanstack/react-router";
import { MonthBillsPage } from "@/components/ledger/MonthBillsPage";

export const Route = createFileRoute("/_authenticated/contas")({
  head: () => ({
    meta: [
      { title: "Contas do Mês — Meu Acessor" },
      { name: "description", content: "Faturas e contas fixas que vencem no mês, com controle de pagamento." },
      { property: "og:title", content: "Contas do Mês — Meu Acessor" },
      { property: "og:description", content: "Faturas e contas fixas que vencem no mês, com controle de pagamento." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => <MonthBillsPage />,
});
