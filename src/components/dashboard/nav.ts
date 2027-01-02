import {
  Home,
  ArrowLeftRight,
  ConciergeBell,
  CreditCard,
  CalendarCheck,
  BarChart3,
  LayoutGrid,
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

/**
 * Navegação. No computador, todas as seções ficam na lateral. No celular a barra tem
 * Início, Movimentações, "+", Contas e Mais; o resto se abre por "Mais" (/mais), que lista tudo.
 * Tela nova: acrescente em `pages` de uma seção e ela aparece nos dois lugares.
 */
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
    icon: ArrowLeftRight,
    pages: [
      { to: "/extrato", title: "Extrato", subtitle: "Tudo o que entrou e saiu das contas e cartões" },
      { to: "/notas", title: "Notinhas", subtitle: "Registrar a nota e ligar ao gasto do cartão" },
      { to: "/arrumar", title: "Arrumar gastos", subtitle: "Dizer no que foi cada gasto, tudo de uma vez" },
    ],
  },
  {
    key: "secretaria",
    title: "Secretária",
    icon: ConciergeBell,
    pages: [{ to: "/secretaria", title: "Secretária", subtitle: "Compromissos, pendências e recados" }],
  },
  {
    key: "cartoes",
    title: "Cartões",
    icon: CreditCard,
    pages: [{ to: "/cartoes", title: "Cartões", subtitle: "Faturas, limites e gastos por cartão" }],
  },
  {
    key: "planejamento",
    title: "Contas e metas",
    short: "Contas",
    icon: CalendarCheck,
    pages: [
      { to: "/contas", title: "Contas do mês", subtitle: "O que vence, com Pix e boleto para copiar" },
      { to: "/metas", title: "Metas", subtitle: "Limite, guardar e tetos" },
      { to: "/recorrentes", title: "Contas fixas", subtitle: "O que se repete todo mês" },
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
    { to: "/saldos", title: "Saldos", subtitle: "Contas bancárias e cartões cadastrados" },
    { to: "/categorias", title: "Categorias", subtitle: "Como seus gastos são organizados" },
    { to: "/regras", title: "Regras", subtitle: "Classificação automática dos lançamentos" },
    { to: "/conta", title: "Minha conta", subtitle: "Senha, Google e conector do Claude" },
  ],
};

/** Seções com lugar próprio na barra do celular; as outras acendem "Mais". */
export const TAB_KEYS = ["inicio", "movimentacoes", "planejamento"];

const MORE: Section = {
  key: "mais",
  title: "Mais",
  icon: LayoutGrid,
  pages: [{ to: "/mais", title: "Mais", subtitle: "Todas as telas do app" }],
};

const ALL = [...SECTIONS, SETTINGS, MORE];

export function sectionOf(pathname: string): { section: Section; page: SubPage } {
  for (const s of ALL) {
    const page = s.pages.find((p) => p.to === pathname);
    if (page) return { section: s, page };
  }
  return { section: SECTIONS[0], page: SECTIONS[0].pages[0] };
}
