/** Utilidades puras para comparar descrições de lançamentos (sem acesso a banco ou rede). */

const STOPWORDS = new Set([
  "pagamento",
  "pagamentos",
  "pago",
  "efetuado",
  "efetuada",
  "compra",
  "compras",
  "pix",
  "ted",
  "doc",
  "debito",
  "credito",
  "cartao",
  "cartoes",
  "parcela",
  "parcelas",
  "mensalidade",
  "recebido",
  "transferencia",
  "transf",
  "boleto",
  "titulo",
  "cobranca",
  "conta",
  "ltda",
  "me",
  "sa",
  "eireli",
  "de",
  "da",
  "do",
  "das",
  "dos",
  "e",
  "em",
  "para",
]);

export function tokens(input: string): string[] {
  return input
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t));
}

export interface MatchExample {
  merchant: string;
  category: string;
  amount: number;
  similarity: number;
  /** "strong" = sobreposição textual forte; "alias_amount" = token distintivo + valor próximo. */
  match: "strong" | "alias_amount";
}


interface Candidate {
  description: string;
  category: string;
  amount: number;
}

/**
 * Seleciona até `limit` lançamentos do histórico com semelhança textual forte:
 * interseção >= 2 tokens (ou 1 token quando o alvo só tem um) e cobertura >= 0.66
 * sobre o menor conjunto de tokens. Empates são desempatados pela proximidade de valor.
 */
export function pickSimilar(
  targetDescription: string,
  targetAmount: number,
  candidates: Candidate[],
  limit = 5,
): MatchExample[] {
  const a = new Set(tokens(targetDescription));
  if (a.size === 0) return [];
  const minOverlap = a.size === 1 ? 1 : 2;
  const target = Math.abs(targetAmount);

  const scored: MatchExample[] = [];
  for (const c of candidates) {
    const b = new Set(tokens(c.description));
    if (b.size === 0) continue;
    let inter = 0;
    const shared: string[] = [];
    for (const t of a) if (b.has(t)) { inter++; shared.push(t); }
    if (inter === 0) continue;

    const coverage = inter / Math.min(a.size, b.size);
    const amount = Math.abs(c.amount);
    const amountCloseness =
      target > 0 && amount > 0 ? 1 - Math.min(1, Math.abs(target - amount) / Math.max(target, amount)) : 0;
    const amountDiff = target > 0 && amount > 0 ? Math.abs(target - amount) / Math.max(target, amount) : 1;

    const strong = inter >= Math.min(minOverlap, Math.min(a.size, b.size)) && coverage >= 0.66;
    // Alias: um único token distintivo (>=5 letras) em comum + valor próximo (<=15%).
    const alias = !strong && shared.some((t) => t.length >= 5) && amountDiff <= 0.15;
    if (!strong && !alias) continue;

    const similarity = strong
      ? Math.round((coverage * 0.75 + amountCloseness * 0.25) * 100) / 100
      : Math.round((0.5 + amountCloseness * 0.4) * 100) / 100;
    scored.push({
      merchant: c.description,
      category: c.category,
      amount: c.amount,
      similarity,
      match: strong ? "strong" : "alias_amount",
    });
  }

  return scored.sort((x, y) => y.similarity - x.similarity).slice(0, limit);
}
