import { Link, Outlet, useCanGoBack, useRouter, useRouterState } from "@tanstack/react-router";
import { ChevronLeft, LayoutGrid } from "lucide-react";
import { SidebarProvider, SidebarInset, SidebarTrigger } from "@/components/ui/sidebar";
import { Toaster } from "@/components/ui/sonner";
import { AppSidebar } from "@/components/dashboard/AppSidebar";
import { QuickAdd } from "./QuickAdd";
import { cn } from "@/lib/utils";
import { SECTIONS, TAB_KEYS, sectionOf, type Section } from "./nav";

export function AppShell() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const { section, page } = sectionOf(pathname);
  const inMore = section.key !== "mais" && !TAB_KEYS.includes(section.key);

  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset className="min-w-0 bg-slate-50">
        <header
          className={cn(
            "sticky top-0 z-20 border-b border-slate-200 bg-slate-50/95 px-4 pb-2.5 pt-[calc(env(safe-area-inset-top)+0.625rem)] backdrop-blur-md sm:px-6",
            // No celular o Início tem o próprio topo.
            pathname === "/" && "hidden md:block",
          )}
        >
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <SidebarTrigger
              title="Recolher menu (Ctrl+B)"
              aria-label="Recolher menu"
              className="-ml-1 hidden h-9 w-9 shrink-0 text-slate-600 md:inline-flex"
            />
            {inMore && (
              <button
                type="button"
                // No app da Tela de Início não há botão de voltar do navegador.
                onClick={() => (canGoBack ? router.history.back() : void router.navigate({ to: "/mais" }))}
                aria-label="Voltar"
                className="-my-2 -ml-3 inline-flex h-11 w-10 shrink-0 items-center justify-center text-slate-700 md:hidden"
              >
                <ChevronLeft className="h-6 w-6" />
              </button>
            )}
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-xl font-semibold tracking-tight text-slate-900 md:text-base">
                {section.pages.length > 1 ? section.title : page.title}
              </h1>
              <p className="hidden truncate text-xs text-slate-500 md:block">{page.subtitle}</p>
            </div>
          </div>
          {section.pages.length > 1 && (
            <nav className="no-scrollbar -mx-4 mt-2 flex gap-1.5 overflow-x-auto px-4" aria-label={section.title}>
              {section.pages.map((p) => (
                <Link
                  key={p.to}
                  to={p.to}
                  aria-current={p.to === pathname ? "page" : undefined}
                  className={cn(
                    "inline-flex h-10 shrink-0 items-center rounded-full px-4 text-sm font-medium transition md:h-8 md:px-3 md:text-xs",
                    p.to === pathname ? "bg-slate-900 text-white" : "bg-slate-200/60 text-slate-700 hover:bg-slate-200",
                  )}
                >
                  {p.title}
                </Link>
              ))}
            </nav>
          )}
        </header>

        <main className="mx-auto w-full min-w-0 max-w-[1440px] space-y-4 px-4 pt-4 pb-[calc(env(safe-area-inset-bottom)+6.5rem)] sm:space-y-6 sm:p-6 md:pb-6">
          <Outlet />
        </main>
      </SidebarInset>
      <BottomNav current={section.key} />
      <Toaster position="top-center" richColors />
    </SidebarProvider>
  );
}

/** Barra fixa no celular, com o "+" no centro, ao alcance do polegar. */
function BottomNav({ current }: { current: string }) {
  const [inicio, movimentacoes, contas] = TAB_KEYS.map((k) => SECTIONS.find((s) => s.key === k)!);
  const tab = (s: Section) => (
    <Tab to={s.pages[0].to} label={s.short ?? s.title} icon={s.icon} active={s.key === current} />
  );
  return (
    <nav
      aria-label="Navegação principal"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <div className="grid grid-cols-5 items-center">
        {tab(inicio)}
        {tab(movimentacoes)}
        <div className="flex justify-center">
          <QuickAdd />
        </div>
        {tab(contas)}
        <Tab to="/mais" label="Mais" icon={LayoutGrid} active={!TAB_KEYS.includes(current)} />
      </div>
    </nav>
  );
}

function Tab({ to, label, icon: Icon, active }: { to: string; label: string; icon: Section["icon"]; active: boolean }) {
  return (
    <Link
      to={to}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-16 min-w-0 flex-col items-center justify-center gap-1 text-[11px] tracking-tight",
        active ? "font-semibold text-slate-900" : "font-medium text-slate-500",
      )}
    >
      <Icon className={cn("h-6 w-6", active && "stroke-[2.4]")} />
      <span className="whitespace-nowrap">{label}</span>
    </Link>
  );
}
