import { createFileRoute } from "@tanstack/react-router";
import { StatementPage } from "@/components/ledger/StatementPage";
import { isQuickFilter, type QuickFilter } from "@/core/ledger/statement";

export const Route = createFileRoute("/_authenticated/extrato")({
  validateSearch: (s: Record<string, unknown>): { conta?: string; ver?: QuickFilter; mes?: string } => ({
    conta: typeof s["conta"] === "string" ? s["conta"] : undefined,
    ver: isQuickFilter(s["ver"]) ? s["ver"] : undefined,
    mes: typeof s["mes"] === "string" && /^\d{4}-\d{2}$/.test(s["mes"]) ? s["mes"] : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Movimentações — Meu Acessor" },
      { name: "description", content: "Todas as movimentações das contas e cartões, com filtros e classificação rápida." },
      { property: "og:title", content: "Extrato — Meu Acessor" },
      { property: "og:description", content: "Todas as movimentações das contas e cartões, com filtros e classificação rápida." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ExtratoPage,
});

function ExtratoPage() {
  const { conta, ver, mes } = Route.useSearch();
  return (
    <StatementPage
      key={`${conta ?? ""}|${ver ?? ""}|${mes ?? ""}`}
      initialAccount={conta}
      initialQuick={ver}
      initialMonth={mes}
    />
  );
}
