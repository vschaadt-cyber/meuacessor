/**
 * Categorias do usuário (tabela fin_categories).
 * Este módulo é puro: só tipos, rótulos, slug e resolução de exibição.
 */
import {
  Home,
  ShoppingCart,
  HeartPulse,
  GraduationCap,
  Car,
  Fuel,
  UtensilsCrossed,
  Gamepad2,
  Shirt,
  ShoppingBag,
  Repeat,
  Wrench,
  Plane,
  Gift,
  PawPrint,
  Baby,
  HandHeart,
  Receipt,
  Undo2,
  MoreHorizontal,
  Briefcase,
  Coins,
  RotateCcw,
  Dumbbell,
  type LucideIcon,
} from "lucide-react";

export type CategoryKind = "expense" | "income";
export type CategoryGroup = "essencial" | "estilo_vida" | "financeiro" | "outros";

export interface LedgerCategory {
  id: string;
  slug: string;
  label: string;
  color: string;
  icon: string | null;
  group_key: CategoryGroup;
  counts_as_spending: boolean;
  kind: CategoryKind;
  monthly_budget: number | null;
  is_system: boolean;
  active: boolean;
  sort_order: number;
}

export const GROUP_LABEL: Record<CategoryGroup, string> = {
  essencial: "Essenciais",
  estilo_vida: "Estilo de vida",
  financeiro: "Financeiro",
  outros: "Outros",
};

export const GROUP_ORDER: CategoryGroup[] = ["essencial", "estilo_vida", "financeiro", "outros"];

export const GROUP_COLOR: Record<CategoryGroup, string> = {
  essencial: "#0ea5e9",
  estilo_vida: "#ec4899",
  financeiro: "#f59e0b",
  outros: "#94a3b8",
};

/** Ícones disponíveis no cadastro (nomes iguais aos do lucide). */
export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  Home,
  ShoppingCart,
  ShoppingBag,
  UtensilsCrossed,
  Fuel,
  Car,
  Plane,
  HeartPulse,
  Dumbbell,
  GraduationCap,
  Gamepad2,
  Shirt,
  Repeat,
  Wrench,
  Gift,
  PawPrint,
  Baby,
  HandHeart,
  Receipt,
  Undo2,
  Briefcase,
  Coins,
  RotateCcw,
  MoreHorizontal,
};

export const CATEGORY_ICON_NAMES = Object.keys(CATEGORY_ICONS);

export const CATEGORY_PALETTE = [
  "#10b981",
  "#14b8a6",
  "#06b6d4",
  "#0ea5e9",
  "#6366f1",
  "#8b5cf6",
  "#a855f7",
  "#d946ef",
  "#ec4899",
  "#f43f5e",
  "#ef4444",
  "#f59e0b",
  "#84cc16",
  "#64748b",
];

export function categoryIcon(name: string | null | undefined): LucideIcon {
  return (name && CATEGORY_ICONS[name]) || MoreHorizontal;
}

/** "Compras — Roupas" -> "compras_roupas" */
export function slugify(label: string): string {
  return label
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
}

/** Garante slug único: colidindo, usa _2, _3, ... */
export function uniqueSlug(label: string, taken: Iterable<string>): string {
  const base = slugify(label) || "categoria";
  const set = new Set(taken);
  if (!set.has(base)) return base;
  let i = 2;
  while (set.has(`${base}_${i}`)) i++;
  return `${base}_${i}`;
}

/** Fallback usado apenas se a consulta de categorias falhar. */
export const FALLBACK_CATEGORIES: LedgerCategory[] = [
  ["mercado", "Mercado", "#10b981", "ShoppingCart", "essencial"],
  ["combustivel", "Combustível", "#f59e0b", "Fuel", "essencial"],
  ["casa", "Casa", "#6366f1", "Home", "essencial"],
  ["saude", "Saúde", "#14b8a6", "HeartPulse", "essencial"],
  ["educacao", "Educação", "#0ea5e9", "GraduationCap", "essencial"],
  ["transporte", "Transporte", "#06b6d4", "Car", "essencial"],
  ["restaurantes", "Restaurantes", "#ef4444", "UtensilsCrossed", "estilo_vida"],
  ["lazer", "Lazer", "#ec4899", "Gamepad2", "estilo_vida"],
  ["assinaturas", "Assinaturas", "#8b5cf6", "Repeat", "estilo_vida"],
  ["compras", "Compras", "#f97316", "ShoppingBag", "estilo_vida"],
  ["cat_compras_roupas", "Roupas", "#d946ef", "Shirt", "estilo_vida"],
  ["viagem", "Viagem", "#0284c7", "Plane", "estilo_vida"],
  ["pets", "Pets", "#a16207", "PawPrint", "estilo_vida"],
  ["servicos", "Serviços", "#475569", "Wrench", "essencial"],
  ["filhos", "Filhos", "#f472b6", "Baby", "essencial"],
  ["tarifas", "Tarifas e juros", "#b91c1c", "Receipt", "financeiro"],
  ["doacoes", "Doações", "#16a34a", "HandHeart", "outros"],
  ["ajustes", "Estornos e ajustes", "#94a3b8", "Undo2", "financeiro"],
  ["outros", "Outros", "#64748b", "MoreHorizontal", "outros"],
].map(([slug, label, color, icon, group], i) => ({
  id: `fallback-${slug}`,
  slug: slug as string,
  label: label as string,
  color: color as string,
  icon: icon as string,
  group_key: group as CategoryGroup,
  counts_as_spending: true,
  kind: "expense" as const,
  monthly_budget: null,
  is_system: slug === "outros",
  active: true,
  sort_order: (i + 1) * 10,
}));

export const UNKNOWN_CATEGORY: LedgerCategory = {
  id: "unknown",
  slug: "outros",
  label: "Outros",
  color: "#64748b",
  icon: "MoreHorizontal",
  group_key: "outros",
  counts_as_spending: true,
  kind: "expense",
  monthly_budget: null,
  is_system: true,
  active: true,
  sort_order: 999,
};

export function indexCategories(list: LedgerCategory[]): Map<string, LedgerCategory> {
  return new Map(list.map((c) => [c.slug, c]));
}

/** Slug desconhecido sempre cai em "Outros". */
export function categoryOf(slug: string | null | undefined, index: Map<string, LedgerCategory>): LedgerCategory {
  if (!slug) return index.get("outros") ?? UNKNOWN_CATEGORY;
  return index.get(slug) ?? index.get("outros") ?? UNKNOWN_CATEGORY;
}

export function sortCategories(list: LedgerCategory[]): LedgerCategory[] {
  return [...list].sort(
    (a, b) =>
      GROUP_ORDER.indexOf(a.group_key) - GROUP_ORDER.indexOf(b.group_key) ||
      a.sort_order - b.sort_order ||
      a.label.localeCompare(b.label, "pt-BR"),
  );
}
