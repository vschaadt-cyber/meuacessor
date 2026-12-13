import { Outlet, useRouterState } from "@tanstack/react-router";
import { SidebarProvider, SidebarInset, SidebarTrigger } from "@/components/ui/sidebar";
import { Toaster } from "@/components/ui/sonner";
import { AppSidebar } from "@/components/dashboard/AppSidebar";

const TITLES: Record<string, { title: string; subtitle: string }> = {
  "/": { title: "Dashboard", subtitle: "Como está sua vida financeira hoje" },
  "/gastos": { title: "Gastos", subtitle: "No que você mais gastou no mês" },
  "/extrato": { title: "Extrato", subtitle: "Todas as movimentações das contas e cartões" },
  "/cartoes": { title: "Cartões", subtitle: "Faturas, limites e gastos por cartão" },
  "/saldos": { title: "Contas & Saldos", subtitle: "Quanto você tem em cada conta" },
  "/receitas": { title: "Receitas", subtitle: "Tudo o que entrou nas suas contas" },
  "/contas": { title: "Contas do Mês", subtitle: "Tudo o que vence neste mês" },
  "/recorrentes": { title: "Recorrentes", subtitle: "Lembretes de contas fixas" },
  "/categorias": { title: "Categorias", subtitle: "Como seus gastos são organizados" },
  "/regras": { title: "Regras", subtitle: "Classificação automática dos lançamentos" },
  "/importar": { title: "Importar", subtitle: "Bancos conectados e faturas em PDF" },
  "/conta": { title: "Minha conta", subtitle: "Senha e acesso" },
};

export function AppShell() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const meta = TITLES[pathname] ?? TITLES["/"];

  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset className="min-w-0 bg-slate-50/60">
        <header className="sticky top-0 z-20 border-b border-slate-200/70 bg-white/85 px-3 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] backdrop-blur-md supports-[backdrop-filter]:bg-white/70 sm:px-6 sm:py-3">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <SidebarTrigger
              title="Recolher menu (Ctrl+B)"
              aria-label="Recolher menu"
              className="-ml-1 h-9 w-9 shrink-0 rounded-lg border border-slate-200/80 bg-white text-slate-600 shadow-sm transition-all hover:bg-slate-100 hover:text-slate-900 hover:shadow active:scale-95"
            />
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold tracking-tight text-slate-900 sm:text-[15px]">
                {meta.title}
              </h1>
              <p className="hidden truncate text-[11px] leading-tight text-slate-500 sm:block">{meta.subtitle}</p>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full min-w-0 max-w-[1440px] space-y-4 p-3 sm:space-y-6 sm:p-6">
          <Outlet />
          <footer className="pt-4 pb-2 text-center text-[11px] text-slate-400">
            Meu Acessor · Gestão financeira multi-entidade
          </footer>
        </main>
      </SidebarInset>
      <Toaster position="bottom-right" richColors />
    </SidebarProvider>
  );
}
