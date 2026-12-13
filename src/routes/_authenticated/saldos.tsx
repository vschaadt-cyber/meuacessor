import { createFileRoute } from "@tanstack/react-router";
import { AccountsPage } from "@/components/ledger/AccountsPage";

export const Route = createFileRoute("/_authenticated/saldos")({
  head: () => ({
    meta: [
      { title: "Contas & Saldos — Meu Acessor" },
      { name: "description", content: "Saldo de cada conta bancária, entradas, saídas e última sincronização." },
      { property: "og:title", content: "Contas & Saldos — Meu Acessor" },
      { property: "og:description", content: "Saldo de cada conta bancária, entradas, saídas e última sincronização." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AccountsPage,
});
