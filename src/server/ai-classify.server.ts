/**
 * Núcleo de classificação automática (servidor).
 * Ordem: regras aprendidas/histórico do próprio usuário primeiro, IA (Claude) depois.
 * Sem chave de IA, só o consenso do histórico é aplicado.
 * NUNCA sobrescreve campos presentes em manual_fields.
 */
import { z } from "zod";
import { FALLBACK_CATEGORIES } from "@/core/ledger/categories";
import type { Sql } from "./db.server";
import { AI_MODEL, aiEnabled, askText } from "./ai.server";
import { pickSimilar, tokens, type MatchExample } from "@/core/merchant-match";

export const MODEL = AI_MODEL;
const CATEGORY_IDS = FALLBACK_CATEGORIES.map((c) => c.slug);
export const CONFIDENCE_THRESHOLD = 0.75;

const Suggestion = z.object({
  merchant: z.string().min(1).max(80),
  category: z.string().min(1).max(60),
  subcategory: z.string().max(60).nullable(),
  confidence: z.number().min(0).max(1),
});
export type AiSuggestion = z.infer<typeof Suggestion>;

/** Categorias de gasto ativas do usuário (fin_categories); catálogo antigo só como fallback. */
export async function allowedCategories(
  sql: Sql,
  userId: string,
): Promise<string[]> {
  const rows = await sql`
    SELECT slug FROM fin_categories WHERE user_id = ${userId} AND active AND kind = 'expense'`;
  const slugs = rows.map((c) => c.slug as string).filter(Boolean);
  return slugs.length > 0 ? slugs : [...CATEGORY_IDS];
}

/** Extrai apenas sinais textuais seguros do payload bruto (nunca documentos, contas, CPF/CNPJ ou ids). */
export function extractRawSignals(raw: unknown): {
  merchantName: string | null;
  providerCategory: string | null;
  method: string | null;
} {
  const obj = (v: unknown): Record<string, unknown> | null =>
    v && typeof v === "object" && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : null;
  const str = (v: unknown): string | null => {
    if (typeof v !== "string") return null;
    const t = v.trim();
    if (!t || t.length > 80) return null;
    if (/\d{6,}/.test(t.replace(/\D/g, "").length >= 6 ? t : "")) return null;
    return t;
  };
  const r = obj(raw);
  if (!r) return { merchantName: null, providerCategory: null, method: null };
  const receiver = str(obj(obj(r["paymentData"])?.["receiver"])?.["name"]);
  const business = str(obj(r["merchant"])?.["businessName"]);
  const descRaw = str(r["descriptionRaw"]);
  return {
    merchantName: receiver ?? business ?? descRaw,
    providerCategory: str(r["category"]),
    method: str(r["operationType"]) ?? str(r["paymentMethod"]),
  };
}

export function historyConsensus(
  examples: MatchExample[],
): { merchant: string; category: string } | null {
  if (examples.length < 2) return null;
  const top = Math.max(...examples.map((e) => e.similarity));
  if (top < 0.85) return null;

  const norm = (s: string) => tokens(s).join(" ");
  const groups = new Map<string, MatchExample[]>();
  for (const e of examples) {
    const k = norm(e.merchant);
    if (!k) continue;
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const cats = new Set(list.map((e) => e.category));
    if (cats.size !== 1) continue;
    const best = list.reduce((a, b) => (b.similarity > a.similarity ? b : a));
    if (best.similarity < 0.85) continue;
    return { merchant: best.merchant, category: best.category };
  }
  return null;
}

function historyBlock(examples: MatchExample[]): string {
  if (examples.length === 0) return "";
  const lines = examples
    .map(
      (e) =>
        `- "${e.merchant}" | R$ ${Math.abs(e.amount).toFixed(2)} | categoria: ${e.category} | semelhança: ${e.similarity}${e.match === "alias_amount" ? " (mesmo nome-chave e valor próximo)" : ""}`,
    )
    .join("\n");
  return `

Histórico do próprio usuário (lançamentos parecidos já classificados por ele):
${lines}

Se o estabelecimento e o valor forem claramente semelhantes a esse histórico, siga o padrão consistente dele (mesmo nome limpo e mesma categoria) e aumente a confiança. Se a semelhança for fraca ou o histórico for inconsistente, ignore-o e classifique pelo próprio texto.`;
}

export function signalsBlock(s: {
  merchantName: string | null;
  providerCategory: string | null;
  method: string | null;
}): string {
  const parts: string[] = [];
  if (s.merchantName)
    parts.push(
      `- nome do beneficiário informado pelo banco: "${s.merchantName}"`,
    );
  if (s.method) parts.push(`- forma de pagamento: ${s.method}`);
  if (s.providerCategory)
    parts.push(
      `- categoria sugerida pelo banco (sinal fraco, nunca acima do histórico do usuário): ${s.providerCategory}`,
    );
  if (parts.length === 0) return "";
  return `\n${parts.join("\n")}\n\nSe o nome do beneficiário for mais informativo que o texto bancário genérico, use-o como base do merchant.`;
}

export function buildPrompt(
  description: string,
  amount: number,
  extra: string,
  allowed: string[] = [...CATEGORY_IDS],
) {
  return `Você classifica lançamentos financeiros brasileiros.

Categorias permitidas (use exatamente o id): ${allowed.join(", ")}.

Lançamento:
- descrição original: "${description}"
- valor: R$ ${amount.toFixed(2)}${extra}


Responda SOMENTE um JSON válido, sem texto extra, no formato:
{"merchant":"nome limpo do estabelecimento","category":"<um dos ids acima>","subcategory":"detalhe curto ou null","confidence":0.0}

Regras: merchant sem códigos, parcelas ou sufixos de operadora; category obrigatoriamente um dos ids; subcategory curta (até 3 palavras) ou null; confidence entre 0 e 1 refletindo sua certeza real.`;
}

export function parseSuggestion(
  text: string,
  allowed: string[] = [...CATEGORY_IDS],
): AiSuggestion | null {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = Suggestion.safeParse(
      JSON.parse(cleaned.slice(start, end + 1)),
    );
    if (!parsed.success) return null;
    // categoria fora da lista do usuário nunca é aplicada
    return allowed.includes(parsed.data.category) ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Pede sugestão à IA. Retorna null se a IA estiver desligada ou a resposta for inválida. */
export async function askAi(
  description: string,
  amount: number,
  extra: string,
  allowed: string[] = [...CATEGORY_IDS],
): Promise<AiSuggestion | null> {
  if (!aiEnabled()) return null;
  const text = await askText(buildPrompt(description, amount, extra, allowed), {
    maxOutputTokens: 300,
  });
  return parseSuggestion(text, allowed);
}

type Any = Record<string, any>;

export interface ClassifyResult {
  ok: boolean;
  model: string;
  suggestion: AiSuggestion | null;
  applied: string[];
}

/** Classifica UM lançamento já lido do banco. */
export async function classifyOne(
  sql: Sql,
  userId: string,
  id: string,
): Promise<ClassifyResult> {
  const [entry] = await sql`
    SELECT id, description, description_raw, amount, category, status, manual_fields, raw
    FROM fin_entries WHERE id = ${id} AND user_id = ${userId}`;
  if (!entry) throw new Error("Lançamento não encontrado.");

  const source = (entry.description_raw || entry.description || "").trim();
  if (!source)
    return { ok: false, model: MODEL, suggestion: null, applied: [] };

  const manual = new Set<string>(
    ((entry.manual_fields as string[] | null) ?? []).map(String),
  );

  const history = await sql`
    SELECT description, description_raw, category, amount FROM fin_entries
    WHERE user_id = ${userId} AND superseded = false AND id <> ${id}
      AND category <> 'outros' AND description IS NOT NULL
    ORDER BY date DESC LIMIT 500`;

  const signals = extractRawSignals(entry.raw);
  const matchText = [signals.merchantName, source].filter(Boolean).join(" ");

  const examples = pickSimilar(
    matchText,
    Number(entry.amount),
    (history ?? [])
      .map((h: Any) => ({
        description: (h.description || h.description_raw || "").trim(),
        category: String(h.category),
        amount: Number(h.amount),
      }))
      .filter((h: Any) => h.description.length > 0),
    5,
  );

  const consensus = historyConsensus(examples);

  // Histórico/recorrência primeiro; a IA complementa (e é dispensável).
  const allowed = await allowedCategories(sql, userId);
  const suggestion = await askAi(
    source,
    Number(entry.amount),
    signalsBlock(signals) + historyBlock(examples),
    allowed,
  );
  if (!suggestion && !consensus)
    return { ok: false, model: MODEL, suggestion: null, applied: [] };

  const resolution: "history_consensus" | "ai" = consensus
    ? "history_consensus"
    : "ai";
  const finalMerchant = consensus?.merchant ?? suggestion!.merchant;
  const finalCategory = consensus?.category ?? suggestion!.category;
  const confidence = consensus
    ? Math.max(0.9, suggestion?.confidence ?? 0)
    : suggestion!.confidence;

  const applied: string[] = [];
  const patch: Record<string, unknown> = {};
  if (!manual.has("category")) {
    patch["category"] = finalCategory;
    applied.push("category");
  }
  if (!manual.has("description")) {
    patch["description"] = finalMerchant;
    applied.push("description");
  }
  if (applied.length > 0)
    patch["status"] =
      confidence >= CONFIDENCE_THRESHOLD ? "classified" : "review";

  const prevRaw =
    entry.raw && typeof entry.raw === "object" && !Array.isArray(entry.raw)
      ? (entry.raw as Record<string, unknown>)
      : {};
  patch["raw"] = {
    ...prevRaw,
    ai_classification: {
      merchant: finalMerchant,
      category: finalCategory,
      resolution,
      ai_merchant: suggestion?.merchant ?? null,
      ai_category: suggestion?.category ?? null,
      subcategory: suggestion?.subcategory ?? null,
      confidence,
      model: MODEL,
      classified_at: new Date().toISOString(),
      applied,
      context_matches: examples.map((e) => ({
        merchant: e.merchant,
        category: e.category,
        amount: e.amount,
        similarity: e.similarity,
        match: e.match,
      })),
    },
  };

  patch["raw"] = sql.json(patch["raw"] as never);
  await sql`UPDATE fin_entries SET ${sql(patch)} WHERE id = ${id} AND user_id = ${userId}`;

  return { ok: true, model: MODEL, suggestion: suggestion ?? null, applied };
}

/** Classifica uma lista de lançamentos novos (usado após sincronizar/importar). */
export async function classifyMany(
  sql: Sql,
  userId: string,
  ids: string[],
  max = 60,
) {
  let done = 0;
  let failed = 0;
  for (const id of ids.slice(0, max)) {
    try {
      const r = await classifyOne(sql, userId, id);
      if (r.ok) done++;
      else failed++;
    } catch {
      failed++;
    }
  }
  return { done, failed, skipped: Math.max(0, ids.length - max) };
}

/** Ids pendentes (review ou sem categoria definida), sem tocar no que é manual. */
export async function pendingEntryIds(
  sql: Sql,
  userId: string,
  limit = 50,
): Promise<string[]> {
  const data = await sql`
    SELECT id, status, category, manual_fields FROM fin_entries
    WHERE user_id = ${userId} AND superseded = false AND (status = 'review' OR category = 'outros')
    ORDER BY date DESC LIMIT ${limit}`;
  return data
    .filter((e: Any) => {
      const m = new Set<string>((e.manual_fields ?? []).map(String));
      return !(m.has("category") && m.has("description"));
    })
    .map((e: Any) => e.id as string);
}
