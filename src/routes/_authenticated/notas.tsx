import { createFileRoute } from "@tanstack/react-router";
import { ReceiptsPage } from "@/components/receipts/ReceiptsPage";

export const Route = createFileRoute("/_authenticated/notas")({
  head: () => ({ meta: [{ title: "Notinhas — Meu Acessor" }] }),
  component: ReceiptsPage,
});
