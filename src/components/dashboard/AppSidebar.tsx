import {
  LayoutDashboard,
  Receipt,
  Repeat,
  Upload,
  CreditCard,
  Wallet,
  CalendarCheck,
  Landmark,
  TrendingUp,
  Sparkles,
  PieChart,
  LogOut,
  UserCog,
  Tags,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { logout } from "@/functions/auth.functions";

const overview = [
  { to: "/", title: "Dashboard", icon: LayoutDashboard },
  { to: "/gastos", title: "Gastos", icon: PieChart },
  { to: "/extrato", title: "Extrato", icon: Receipt },
  { to: "/cartoes", title: "Cartões", icon: CreditCard },
  { to: "/saldos", title: "Contas & Saldos", icon: Landmark },
  { to: "/receitas", title: "Receitas", icon: TrendingUp },
] as const;

const planning = [
  { to: "/contas", title: "Contas do Mês", icon: CalendarCheck },
  { to: "/recorrentes", title: "Recorrentes", icon: Repeat },
] as const;

const settings = [
  { to: "/categorias", title: "Categorias", icon: Tags },
  { to: "/regras", title: "Regras", icon: Sparkles },
  { to: "/importar", title: "Importar", icon: Upload },
  { to: "/conta", title: "Minha conta", icon: UserCog },
] as const;

export function AppSidebar() {
  const { isMobile, setOpenMobile, state } = useSidebar();
  const collapsed = state === "collapsed";
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const doLogout = useServerFn(logout);
  const close = () => {
    if (isMobile) setOpenMobile(false);
  };

  return (
    <Sidebar
      collapsible="icon"
      className="border-r border-sidebar-border/60 bg-gradient-to-b from-sidebar via-sidebar to-sidebar/95"
    >
      <SidebarHeader className="border-b border-sidebar-border/50">
        <div className="flex items-center gap-3 px-2 py-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sidebar-primary to-sidebar-primary/70 text-sidebar-primary-foreground shadow-lg shadow-sidebar-primary/30 ring-1 ring-white/10">
            <Wallet className="h-5 w-5" />
          </div>
          {!collapsed && (
            <span className="truncate text-[15px] font-bold tracking-tight text-sidebar-foreground">Meu Acessor</span>
          )}
        </div>
      </SidebarHeader>

      <SidebarContent className="px-1 py-2">
        {(
          [
            ["Visão", overview],
            ["Planejamento", planning],
            ["Configurações", settings],
          ] as const
        ).map(([label, items]) => (
          <SidebarGroup key={label}>
            <SidebarGroupLabel className="px-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-sidebar-foreground/45">
              {label}
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu className="gap-1">
                {items.map((it) => (
                  <NavItem
                    key={it.to}
                    isActive={pathname === it.to}
                    icon={it.icon}
                    label={it.title}
                    to={it.to}
                    onClose={close}
                  />
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>

      <SidebarFooter className="border-t border-sidebar-border/50">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Sair"
              onClick={async () => {
                await doLogout();
                await navigate({ to: "/login" });
              }}
            >
              <LogOut className="h-4 w-4" />
              <span>Sair</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>

      <SidebarRail />
    </Sidebar>
  );
}


type NavItemProps = {
  isActive: boolean;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  to: string;
  onClose: () => void;
};

function NavItem({ isActive, icon: Icon, label, to, onClose }: NavItemProps) {
  const itemClass = [
    "group/nav relative h-11 rounded-lg font-medium transition-all duration-200 md:h-9",
    "data-[active=true]:bg-gradient-to-r data-[active=true]:from-sidebar-primary/25 data-[active=true]:to-sidebar-primary/5",
    "data-[active=true]:text-sidebar-foreground data-[active=true]:shadow-[inset_0_0_0_1px_oklch(from_var(--sidebar-primary)_l_c_h_/_0.25)]",
    "hover:bg-sidebar-accent/60",
  ].join(" ");

  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={isActive} tooltip={label} className={itemClass}>
        <Link to={to} onClick={onClose}>
          <span
            aria-hidden
            className="pointer-events-none absolute left-0 top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-r-full bg-sidebar-primary opacity-0 transition-opacity duration-200 group-data-[active=true]/nav:opacity-100"
          />
          <Icon className="h-4 w-4 shrink-0 transition-transform duration-200 group-hover/nav:scale-110" />
          <span className="truncate">{label}</span>
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
