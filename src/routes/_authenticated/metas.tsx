import { createFileRoute } from "@tanstack/react-router";
import { GoalsPage } from "@/components/budget/GoalsPage";

export const Route = createFileRoute("/_authenticated/metas")({
  head: () => ({ meta: [{ title: "Metas — Meu Acessor" }] }),
  component: GoalsPage,
});
