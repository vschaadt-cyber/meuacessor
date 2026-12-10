import type { LedgerAccount, LedgerEntry, LedgerRule } from "./types";

/** Chave comparável do estabelecimento (ignora acentos, números, parcelas). */
export function merchantKey(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\d+\/\d+/g, " ")
    .replace(/\b\d{2}\/\d{2}(?:\/\d{2,4})?\b/g, " ")
    .replace(/[^a-z ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter((w) => w.length > 1)
    .slice(0, 3)
    .join(" ");
}

export interface Classification {
  entity: LedgerEntry["entity"];
  category: string;
  description?: string;
  ruleId: string | null;
  status: "review" | "classified";
}

/**
 * Hierarquia:
 * 1. regra do estabelecimento + conta/cartão
 * 2. regra do estabelecimento (qualquer conta)
 * 3. entidade padrão da conta/cartão
 * 4. senão → "Revisar"
 */
export function classifyEntry(
  entry: Pick<LedgerEntry, "description" | "description_raw" | "category" | "entity">,
  account: LedgerAccount | undefined,
  rules: LedgerRule[],
): Classification {
  const key = merchantKey(entry.description_raw || entry.description || "");
  const active = rules.filter((r) => r.active && r.match_key === key);
  const scoped = active.find((r) => account && r.account_id === account.id);
  const global = active.find((r) => !r.account_id);
  const rule = scoped ?? global;

  if (rule) {
    return {
      entity: rule.entity ?? account?.default_entity ?? "pessoal",
      category: rule.category ?? entry.category ?? "outros",
      description: rule.clean_name ?? undefined,
      ruleId: rule.id,
      status: "classified",
    };
  }

  return {
    entity: account?.default_entity ?? entry.entity ?? "pessoal",
    category: entry.category ?? "outros",
    ruleId: null,
    status: entry.category && entry.category !== "outros" ? "classified" : "review",
  };
}
