import { createFileRoute } from "@tanstack/react-router";
import { ReviewPage } from "@/components/ledger/ReviewPage";

export const Route = createFileRoute("/_authenticated/arrumar")({
  head: () => ({ meta: [{ title: "Arrumar gastos — Meu Acessor" }] }),
  component: ReviewPage,
});
