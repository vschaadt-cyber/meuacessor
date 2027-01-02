import { Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ChevronRight, LogOut } from "lucide-react";
import { logout } from "@/functions/auth.functions";
import { SECTIONS, SETTINGS } from "./nav";

/** Índice do app: todas as telas, pelo nome e pelo que respondem. */
export function MorePage() {
  const navigate = useNavigate();
  const doLogout = useServerFn(logout);
  // O que não tem lugar na barra vem primeiro; o resto fica junto para ser achado pelo nome.
  const order = ["secretaria", "cartoes", "analises", "planejamento", "movimentacoes"];
  const sections = [...order.flatMap((k) => SECTIONS.filter((s) => s.key === k)), SETTINGS];

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {sections.map(({ key, title, icon: Icon, pages }) => (
        <section key={key} aria-labelledby={`mais-${key}`}>
          <h2 id={`mais-${key}`} className="flex items-center gap-2 px-1 text-sm font-semibold text-slate-600">
            <Icon className="h-4 w-4" /> {title}
          </h2>
          <ul className="mt-1.5 divide-y divide-slate-100 rounded-2xl bg-white">
            {pages.map((p) => (
              <li key={p.to}>
                <Link to={p.to} className="flex min-h-14 items-center gap-3 px-4 py-2.5 active:bg-slate-50">
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-medium text-slate-900">{p.title}</span>
                    <span className="block text-sm leading-snug text-slate-500">{p.subtitle}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <button
        type="button"
        onClick={async () => {
          await doLogout();
          await navigate({ to: "/login" });
        }}
        className="flex min-h-12 items-center gap-2 px-1 text-base font-medium text-slate-700"
      >
        <LogOut className="h-4 w-4" /> Sair
      </button>
    </div>
  );
}
