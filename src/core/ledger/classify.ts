import type { LedgerAccount, LedgerEntry, LedgerRule } from "./types";

const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/** Pix, TED e transferência: o texto do banco é igual para todo mundo; quem importa é o favorecido. */
const TRANSFER_TEXT = /^(pix|ted|doc|transf\w*|pagamento pix)\b/;
/** Boleto sem o nome de quem recebe: nada no texto diz qual é. */
const ANONYMOUS_TEXT = /^deb\.? ?tit(ulo|\.)? ?cobranca/;
const NOT_A_NAME = new Set([
  "pag", "pagamento", "pix", "enviado", "recebido", "emitido", "transferencia", "ted", "doc", "docto", "des", "rem",
]);

const PARTICLES = new Set(["de", "da", "do", "das", "dos"]);

/**
 * Chave do favorecido: "pix " + nome, ou os dígitos visíveis do documento quando o banco
 * esconde o nome. Vazia quando não dá para saber quem é (não pode virar regra).
 */
function payeeKey(text: string): string {
  // Bradesco: "PIX ENVIADO - DES  Nome   09/10 - DOCTO: 123"
  const named = text.match(/\b(?:des|rem)\b[ :]+(.+)$/);
  // Sicoob para Sicoob: "TRANSF.REALIZADA PIX SICOOB - FAV.: Nome|...|@quem pagou"
  const favored = text.match(/\bfav\.?:? *([^|]+)/);
  const parts = favored
    ? [favored[1]]
    : text.includes("|")
      ? text.split("|").slice(1)
      : named
        ? [named[1]]
        : [];
  for (const part of parts) {
    const words = part
      .replace(/- ?docto.*$/, " ")
      .replace(/[^a-z ]+/g, " ")
      .split(" ")
      .filter((w) => w.length > 1 && !PARTICLES.has(w));
    if (words.length && !NOT_A_NAME.has(words[0])) return `pix ${words.slice(0, 6).join(" ")}`;
    const digits = part.replace(/\D+/g, "");
    if (digits.length >= 6) return `pix ${digits}`;
  }
  return "";
}

/** Chave comparável do estabelecimento (ignora acentos, números, parcelas). Vazia = sem identificação. */
export function merchantKey(text: string): string {
  const base = plain(text).trim();
  if (ANONYMOUS_TEXT.test(base)) return "";
  if (TRANSFER_TEXT.test(base) && (base.includes("|") || /\b(des|rem|fav)\b/.test(base))) return payeeKey(base);
  return base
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
  const active = key ? rules.filter((r) => r.active && r.match_key === key) : [];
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
