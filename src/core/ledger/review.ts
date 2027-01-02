/** Agrupa o que está sem categoria por favorecido ou loja, para classificar tudo de uma vez. */
import { merchantKey } from "./classify";
import { entryDisplay } from "./display";
import type { EntityId, Flow } from "./types";

export interface ReviewEntry {
  id: string;
  date: string;
  description: string;
  description_raw: string | null;
  amount: number;
  flow: Flow;
  category: string;
  status: "review" | "classified";
  entity: EntityId;
  manual_fields: string[];
}

export interface ReviewGroup {
  /** Chave da regra; vazia = só vale para estes lançamentos. */
  key: string;
  name: string;
  /** false = o banco não disse quem é; a tela pede o nome. */
  named: boolean;
  kind: "gasto" | "saque";
  ids: string[];
  total: number;
  count: number;
  lastDate: string;
  /** Categoria que o dono já usou para este mesmo favorecido. */
  suggestion: string | null;
}

const isWithdrawal = (e: ReviewEntry) =>
  e.flow === "transfer" &&
  e.amount < 0 &&
  /^SAQUE/i.test(e.description_raw ?? e.description) &&
  !e.manual_fields.includes("flow");

const ANONYMOUS = "Destinatário não informado";
/** Boleto ou Pix em que o banco só repete o tipo da operação. */
const NAMELESS = /^(pag|d[eé]b|pix|pagamento)\b/i;

/** Recebe os lançamentos pessoais do período (revisados ou não); maior valor primeiro. */
export function reviewGroups(
  entries: ReviewEntry[],
  recurring: { match_key: string | null; category: string }[] = [],
): ReviewGroup[] {
  const known = new Map<string, Map<string, number>>();
  const groups = new Map<string, ReviewGroup>();
  for (const e of entries) {
    const text = e.description_raw || e.description;
    const key = merchantKey(text);
    const pending =
      e.flow === "expense" && e.amount < 0 && e.status === "review";
    const withdrawal = isWithdrawal(e);
    if (!pending && !withdrawal) {
      if (
        key &&
        e.flow === "expense" &&
        e.status === "classified" &&
        e.category !== "outros"
      ) {
        const votes = known.get(key) ?? new Map<string, number>();
        votes.set(e.category, (votes.get(e.category) ?? 0) + 1);
        known.set(key, votes);
      }
      continue;
    }
    // Saque nunca vira regra: cada um pode ter tido um destino.
    const ruleKey = withdrawal ? "" : key;
    const id = ruleKey || e.id;
    const g = groups.get(id);
    if (g) {
      g.ids.push(e.id);
      g.total += Math.round(Math.abs(e.amount) * 100);
      g.count++;
      if (e.date > g.lastDate) g.lastDate = e.date;
      continue;
    }
    const shown = entryDisplay({
      description: e.description,
      description_raw: e.description_raw,
      amount: e.amount,
    }).name.replace(/^@+\s*/, "");
    const name = withdrawal ? "Saque em dinheiro" : shown;
    const lower = text.toLowerCase();
    const fixed = recurring.find(
      (r) =>
        r.match_key?.trim() && lower.includes(r.match_key.trim().toLowerCase()),
    );
    groups.set(id, {
      key: ruleKey,
      name,
      named:
        withdrawal ||
        !(
          name === ANONYMOUS ||
          /^pix \d+$/.test(key) ||
          (!key && NAMELESS.test(name))
        ),
      kind: withdrawal ? "saque" : "gasto",
      ids: [e.id],
      total: Math.round(Math.abs(e.amount) * 100),
      count: 1,
      lastDate: e.date,
      suggestion: withdrawal ? null : (fixed?.category ?? null),
    });
  }
  return [...groups.values()]
    .map((g) => ({
      ...g,
      total: g.total / 100,
      suggestion:
        g.suggestion ??
        [...(known.get(g.key) ?? [])].sort((a, b) => b[1] - a[1])[0]?.[0] ??
        null,
    }))
    .sort((a, b) => b.total - a.total || b.lastDate.localeCompare(a.lastDate));
}
