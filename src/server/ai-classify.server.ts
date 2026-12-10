/**
 * Núcleo de classificação automática (servidor).
 * Ordem: regras aprendidas/histórico do próprio usuário primeiro, Gemini depois.
 * NUNCA sobrescreve campos presentes em manual_fields.
 */
import { generateText } from "ai";
import { z } from "zod";
import { createLovableAiGatewayProvider } from "./ai-gateway.server";
import { CATEGORY_IDS } from "./finance/catalog";
import { pickSimilar, tokens, type MatchExample } from "@/core/merchant-match";

export const MODEL = "google/gemini-3-flash-preview";
export const CONFIDENCE_THRESHOLD = 0.75;

const Suggestion = z.object({
  merchant: z.string().min(1).max(80),
  category: z.string().min(1).max(60),
  subcategory: z.string().max(60).nullable(),
  confidence: z.number().min(0).max(1),
});
export type AiSuggestion = z.infer<typeof Suggestion>;

/** Categorias de gasto ativas do usuário (fin_categories); catálogo antigo só como fallback. */
export async function allowedCategories(supabase: any, userId: string): Promise<string[]> {
  const { data } = await supabase
    .from("fin_categories")
    .select("slug")
    .eq("user_id", userId)
    .eq("active", true)
    .eq("kind", "expense");
  const slugs = (data ?? []).map((c: { slug: string }) => c.slug).filter(Boolean);
  return slugs.length > 0 ? slugs : [...CATEGORY_IDS];
}

/** Extrai apenas sinais textuais seguros do payload bruto (nunca documentos, contas, CPF/CNPJ ou ids). */
export function extractRawSignals(raw: unknown): {
  merchantName: string | null;
  providerCategory: string | null;
  method: string | null;
} {
  const obj = (v: unknown): Record<string, unknown> | null =>
    v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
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

export function historyConsensus(examples: MatchExample[]): { merchant: string; category: string } | null {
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
  if (s.merchantName) parts.push(`- nome do beneficiário informado pelo banco: "${s.merchantName}"`);
  if (s.method) parts.push(`- forma de pagamento: ${s.method}`);
  if (s.providerCategory)
    parts.push(`- categoria sugerida pelo banco (sinal fraco, nunca acima do histórico do usuário): ${s.providerCategory}`);
  if (parts.length === 0) return "";
  return `\n${parts.join("\n")}\n\nSe o nome do beneficiário for mais informativo que o texto bancário genérico, use-o como base do merchant.`;
}

export function buildPrompt(description: string, amount: number, extra: string, allowed: string[] = [...CATEGORY_IDS]) {
  return `Você classifica lançamentos financeiros brasileiros.

Categorias permitidas (use exatamente o id): ${allowed.join(", ")}.

Lançamento:
- descrição original: "${description}"
- valor: R$ ${amount.toFixed(2)}${extra}


Responda SOMENTE um JSON válido, sem texto extra, no formato:
{"merchant":"nome limpo do estabelecimento","category":"<um dos ids acima>","subcategory":"detalhe curto ou null","confidence":0.0}

Regras: merchant sem códigos, parcelas ou sufixos de operadora; category obrigatoriamente um dos ids; subcategory curta (até 3 palavras) ou null; confidence entre 0 e 1 refletindo sua certeza real.`;
}

export function parseSuggestion(text: string, allowed: string[] = [...CATEGORY_IDS]): AiSuggestion | null {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = Suggestion.safeParse(JSON.parse(cleaned.slice(start, end + 1)));
    if (!parsed.success) return null;
    // categoria fora da lista do usuário nunca é aplicada
    return allowed.includes(parsed.data.category) ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function askGemini(
  description: string,
  amount: number,
  extra: string,
  allowed: string[] = [...CATEGORY_IDS],
): Promise<AiSuggestion | null> {
  const key = process.env["LOVABLE_API_KEY"];
  if (!key) throw new Error("Configuração de IA indisponível.");
  const gateway = createLovableAiGatewayProvider(key);
  const { text } = await generateText({
    model: gateway(MODEL),
    prompt: buildPrompt(description, amount, extra, allowed),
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
export async function classifyOne(supabase: Any, userId: string, id: string): Promise<ClassifyResult> {
  const { data: entry, error: readErr } = await supabase
    .from("fin_entries")
    .select("id,description,description_raw,amount,category,status,manual_fields,raw")
    .eq("id", id)
    .eq("user_id", userId)
    .single();
  if (readErr || !entry) throw new Error("Lançamento não encontrado.");

  const source = (entry.description_raw || entry.description || "").trim();
  if (!source) return { ok: false, model: MODEL, suggestion: null, applied: [] };

  const manual = new Set<string>(((entry.manual_fields as string[] | null) ?? []).map(String));

  const { data: history } = await supabase
    .from("fin_entries")
    .select("description,description_raw,category,amount")
    .eq("user_id", userId)
    .eq("superseded", false)
    .neq("id", id)
    .neq("category", "outros")
    .not("description", "is", null)
    .order("date", { ascending: false })
    .limit(500);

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

  // Histórico/recorrência primeiro; Gemini só quando não há consenso confiável.
  const allowed = await allowedCategories(supabase, userId);
  const suggestion = await askGemini(
    source,
    Number(entry.amount),
    signalsBlock(signals) + historyBlock(examples),
    allowed,
  );
  if (!suggestion && !consensus) return { ok: false, model: MODEL, suggestion: null, applied: [] };

  const resolution: "history_consensus" | "gemini" = consensus ? "history_consensus" : "gemini";
  const finalMerchant = consensus?.merchant ?? suggestion!.merchant;
  const finalCategory = consensus?.category ?? suggestion!.category;
  const confidence = consensus ? Math.max(0.9, suggestion?.confidence ?? 0) : suggestion!.confidence;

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
  if (applied.length > 0) patch["status"] = confidence >= CONFIDENCE_THRESHOLD ? "classified" : "review";

  const prevRaw =
    entry.raw && typeof entry.raw === "object" && !Array.isArray(entry.raw) ? (entry.raw as Record<string, unknown>) : {};
  patch["raw"] = {
    ...prevRaw,
    ai_classification: {
      merchant: finalMerchant,
      category: finalCategory,
      resolution,
      gemini_merchant: suggestion?.merchant ?? null,
      gemini_category: suggestion?.category ?? null,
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

  const { error: updErr } = await supabase.from("fin_entries").update(patch).eq("id", id).eq("user_id", userId);
  if (updErr) throw new Error(updErr.message);

  return { ok: true, model: MODEL, suggestion: suggestion ?? null, applied };
}

/** Classifica uma lista de lançamentos novos (usado após sincronizar/importar). */
export async function classifyMany(supabase: Any, userId: string, ids: string[], max = 60) {
  let done = 0;
  let failed = 0;
  for (const id of ids.slice(0, max)) {
    try {
      const r = await classifyOne(supabase, userId, id);
      if (r.ok) done++;
      else failed++;
    } catch {
      failed++;
    }
  }
  return { done, failed, skipped: Math.max(0, ids.length - max) };
}

/** Ids pendentes (review ou sem categoria definida), sem tocar no que é manual. */
export async function pendingEntryIds(supabase: Any, userId: string, limit = 50): Promise<string[]> {
  const { data } = await supabase
    .from("fin_entries")
    .select("id,status,category,manual_fields")
    .eq("user_id", userId)
    .eq("superseded", false)
    .or("status.eq.review,category.eq.outros")
    .order("date", { ascending: false })
    .limit(limit);
  return (data ?? [])
    .filter((e: Any) => {
      const m = new Set<string>((e.manual_fields ?? []).map(String));
      return !(m.has("category") && m.has("description"));
    })
    .map((e: Any) => e.id as string);
}
