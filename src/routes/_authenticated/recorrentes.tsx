import { createFileRoute } from "@tanstack/react-router";
import { RecurringPage } from "@/components/ledger/RecurringPage";

export const Route = createFileRoute("/_authenticated/recorrentes")({
  validateSearch: (s: Record<string, unknown>): { novo?: 1 } => (s["novo"] ? { novo: 1 } : {}),
  head: () => ({
    meta: [
      { title: "Contas fixas — Meu Acessor" },
      { name: "description", content: "Lembretes de contas fixas mensais, com valor, vencimento e conciliação." },
      { property: "og:title", content: "Contas fixas — Meu Acessor" },
      { property: "og:description", content: "Lembretes de contas fixas mensais, com valor, vencimento e conciliação." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: RecurringRoute,
});

function RecurringRoute() {
  const { novo } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <div className="mx-auto max-w-3xl">
      <RecurringPage
        startNew={Boolean(novo)}
        onStarted={() => void navigate({ search: {}, replace: true })}
      />
    </div>
  );
}
