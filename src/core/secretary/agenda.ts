/** Secretária: tipos e organização da lista. Sem banco nem tela. */
import { dayDiff } from "@/core/budget/time";

export const KINDS = ["compromisso", "pendencia", "recado"] as const;
export const AREAS = ["pessoal", "trabalho"] as const;
export type LifeKind = (typeof KINDS)[number];
export type LifeArea = (typeof AREAS)[number];
export type LifeStatus = "open" | "done" | "dismissed";

export interface LifeItem {
  id: string;
  /** Lembrete vem de fin_reminders: só aparece e pode ser removido. */
  kind: LifeKind | "lembrete";
  title: string;
  detail: string;
  person: string;
  area: LifeArea;
  due_on: string | null;
  due_time: string | null;
  origin: "manual" | "claude" | "whatsapp";
}

export type Bucket =
  "atrasado" | "hoje" | "proximos" | "depois" | "recados" | "sem_data";

export const BUCKETS: { key: Bucket; title: string }[] = [
  { key: "atrasado", title: "Atrasado" },
  { key: "hoje", title: "Hoje" },
  { key: "recados", title: "Recados para responder" },
  { key: "proximos", title: "Próximos 7 dias" },
  { key: "sem_data", title: "Sem data" },
  { key: "depois", title: "Mais para frente" },
];

export function bucketOf(
  item: Pick<LifeItem, "kind" | "due_on">,
  today: string,
): Bucket {
  if (!item.due_on) return item.kind === "recado" ? "recados" : "sem_data";
  const days = dayDiff(today, item.due_on);
  if (days < 0) return "atrasado";
  if (days === 0) return "hoje";
  return days <= 7 ? "proximos" : "depois";
}

/** Data, depois hora (dia inteiro primeiro), depois título. */
export function compareItems(a: LifeItem, b: LifeItem): number {
  return (
    (a.due_on ?? "9999").localeCompare(b.due_on ?? "9999") ||
    (a.due_time ?? "").localeCompare(b.due_time ?? "") ||
    a.title.localeCompare(b.title, "pt-BR")
  );
}

export function groupItems(items: LifeItem[], today: string) {
  const sorted = [...items].sort(compareItems);
  return BUCKETS.map((b) => ({
    ...b,
    items: sorted.filter((i) => bucketOf(i, today) === b.key),
  })).filter((g) => g.items.length > 0);
}

/** O que pede atenção hoje: atrasado, do dia e recados sem resposta. */
export function needsToday(items: LifeItem[], today: string): LifeItem[] {
  return groupItems(items, today)
    .filter(
      (g) => g.key === "atrasado" || g.key === "hoje" || g.key === "recados",
    )
    .flatMap((g) => g.items);
}
