import { createFileRoute } from "@tanstack/react-router";
import { MorePage } from "@/components/dashboard/MorePage";

export const Route = createFileRoute("/_authenticated/mais")({
  head: () => ({ meta: [{ title: "Mais — Meu Acessor" }] }),
  component: MorePage,
});
