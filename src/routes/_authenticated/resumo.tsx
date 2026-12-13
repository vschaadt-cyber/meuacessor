import { createFileRoute } from "@tanstack/react-router";
import { LedgerDashboard } from "@/components/ledger/LedgerDashboard";

export const Route = createFileRoute("/_authenticated/resumo")({
  head: () => ({ meta: [{ title: "Mês a mês — Meu Acessor" }] }),
  component: LedgerDashboard,
});
