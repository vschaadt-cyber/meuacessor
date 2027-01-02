import { createFileRoute } from "@tanstack/react-router";
import { SecretaryPage } from "@/components/secretary/SecretaryPage";

export const Route = createFileRoute("/_authenticated/secretaria")({
  // ?novo=1 abre o formulário (usado pelo botão "+").
  validateSearch: (search: Record<string, unknown>): { novo?: 1 } =>
    search["novo"] ? { novo: 1 } : {},
  head: () => ({ meta: [{ title: "Secretária — Meu Acessor" }] }),
  component: SecretariaRoute,
});

function SecretariaRoute() {
  const { novo } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <SecretaryPage
      adding={novo === 1}
      onAdding={(open) =>
        navigate({ search: open ? { novo: 1 } : {}, replace: true })
      }
    />
  );
}
