import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import { Settings } from "lucide-react";
import { SidebarProvider, SidebarInset, SidebarTrigger } from "@/components/ui/sidebar";
import { Toaster } from "@/components/ui/sonner";
import { AppSidebar } from "@/components/dashboard/AppSidebar";
import { cn } from "@/lib/utils";
import { SECTIONS, SETTINGS, sectionOf } from "./nav";

export function AppShell() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { section, page } = sectionOf(pathname);

  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset className="min-w-0 bg-slate-50/60">
        <header className="sticky top-0 z-20 border-b border-slate-200/70 bg-white/85 px-3 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] backdrop-blur-md supports-[backdrop-filter]:bg-white/70 sm:px-6 sm:py-3">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <SidebarTrigger
              title="Recolher menu (Ctrl+B)"
              aria-label="Recolher menu"
              className="-ml-1 hidden h-9 w-9 shrink-0 rounded-lg border border-slate-200/80 bg-white text-slate-600 shadow-sm transition-all hover:bg-slate-100 hover:text-slate-900 hover:shadow active:scale-95 md:inline-flex"
            />
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-base font-semibold tracking-tight text-slate-900 sm:text-[15px]">
                {section.pages.length > 1 ? section.title : page.title}
              </h1>
              <p className="hidden truncate text-[11px] leading-tight text-slate-500 sm:block">{page.subtitle}</p>
            </div>
            <Link
              to="/importar"
              aria-label="Ajustes"
              className={cn(
                "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200/80 bg-white text-slate-600 shadow-sm md:hidden",
                section.key === SETTINGS.key && "bg-slate-900 text-white",
              )}
            >
              <Settings className="h-4 w-4" />
            </Link>
          </div>
          {section.pages.length > 1 && (
            <nav className="-mx-1 mt-2 flex gap-1 overflow-x-auto pb-0.5" aria-label={section.title}>
              {section.pages.map((p) => (
                <Link
                  key={p.to}
                  to={p.to}
                  className={cn(
                    "shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition",
                    p.to === pathname ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200",
                  )}
                >
                  {p.title}
                </Link>
              ))}
            </nav>
          )}
        </header>

        <main className="mx-auto w-full min-w-0 max-w-[1440px] space-y-4 p-3 pb-24 sm:space-y-6 sm:p-6 md:pb-6">
          <Outlet />
          <footer className="pt-4 pb-2 text-center text-[11px] text-slate-400">Meu Acessor</footer>
        </main>
      </SidebarInset>
      <BottomNav current={section.key} />
      <Toaster position="top-center" richColors />
    </SidebarProvider>
  );
}

/** Barra de abas fixa no celular. */
function BottomNav({ current }: { current: string }) {
  return (
    <nav
      aria-label="Navegação principal"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      <ul className="grid grid-cols-5">
        {SECTIONS.map((s) => {
          const Icon = s.icon;
          const active = s.key === current;
          return (
            <li key={s.key}>
              <Link
                to={s.pages[0].to}
                className={cn(
                  "flex flex-col items-center gap-0.5 py-2 text-[10px] font-medium",
                  active ? "text-slate-900" : "text-slate-400",
                )}
              >
                <Icon className={cn("h-5 w-5", active && "stroke-[2.4]")} />
                <span className="max-w-full truncate px-0.5">{s.short ?? s.title}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
