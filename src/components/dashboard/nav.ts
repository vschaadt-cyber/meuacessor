import {
  Home,
  ArrowLeftRight,
  CreditCard,
  CalendarCheck,
  BarChart3,
  Settings,
} from "lucide-react";

export interface SubPage {
  to: string;
  title: string;
  subtitle: string;
}

export interface Section {
  key: string;
  title: string;
  short?: string;
  icon: React.ComponentType<{ className?: string }>;
  pages: SubPage[];
}

/** Navegação principal: 5 abas + Ajustes. Cada aba pode ter sub-telas. */
export const SECTIONS: Section[] = [
  {
    key: "inicio",
    title: "Início",
    icon: Home,
    pages: [{ to: "/", title: "Início", subtitle: "Quanto ainda dá para gastar e o que vence" }],
  },
  {
    key: "movimentacoes",
    title: "Movimentações",
    short: "Extrato",
    icon: ArrowLeftRight,
    pages: [
      { to: "/extrato", title: "Extrato", subtitle: "Tudo o que entrou e saiu das contas e cartões" },
      { to: "/notas", title: "Notinhas", subtitle: "Escaneie o QR code da nota e ligue ao gasto do cartão" },
    ],
  },
  {
    key: "cartoes",
    title: "Cartões",
    icon: CreditCard,
    pages: [{ to: "/cartoes", title: "Cartões", subtitle: "Faturas, limites e gastos por cartão" }],
  },
  {
    key: "planejamento",
    title: "Planejamento",
    short: "Planejar",
    icon: CalendarCheck,
    pages: [
      { to: "/contas", title: "Contas do mês", subtitle: "Tudo o que vence neste mês" },
      { to: "/metas", title: "Metas", subtitle: "Limite, guardar e tetos" },
      { to: "/recorrentes", title: "Recorrentes", subtitle: "Contas fixas e lembretes" },
    ],
  },
  {
    key: "analises",
    title: "Análises",
    icon: BarChart3,
    pages: [
      { to: "/gastos", title: "Gastos", subtitle: "No que você mais gastou no mês" },
      { to: "/receitas", title: "Receitas", subtitle: "Tudo o que entrou nas suas contas" },
      { to: "/resumo", title: "Mês a mês", subtitle: "Entradas, saídas e faturas ao longo dos meses" },
      { to: "/fechamento", title: "Fechamento", subtitle: "Fechamento do mês: o que passou e onde cortar" },
    ],
  },
];

export const SETTINGS: Section = {
  key: "ajustes",
  title: "Ajustes",
  icon: Settings,
  pages: [
    { to: "/importar", title: "Bancos conectados", subtitle: "Sincronizar bancos e importar arquivos" },
    { to: "/saldos", title: "Contas", subtitle: "Contas bancárias e cartões cadastrados" },
    { to: "/categorias", title: "Categorias", subtitle: "Como seus gastos são organizados" },
    { to: "/regras", title: "Regras", subtitle: "Classificação automática dos lançamentos" },
    { to: "/conta", title: "Minha conta", subtitle: "Senha e acesso" },
  ],
};

const ALL = [...SECTIONS, SETTINGS];

export function sectionOf(pathname: string): { section: Section; page: SubPage } {
  for (const s of ALL) {
    const page = s.pages.find((p) => p.to === pathname);
    if (page) return { section: s, page };
  }
  return { section: SECTIONS[0], page: SECTIONS[0].pages[0] };
}
