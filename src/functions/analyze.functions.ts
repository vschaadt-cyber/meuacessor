import { createServerFn } from "@tanstack/react-start";
import { generateText } from "ai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { z } from "zod";
import { requireAuth } from "@/server/middleware";

const CATEGORY_VALUES = [
  "mercado",
  "combustivel",
  "casa",
  "lazer",
  "restaurantes",
  "saude",
  "educacao",
  "assinaturas",
  "transporte",
  "outros",
] as const;

const CategoryEnum = z.enum(CATEGORY_VALUES);

const TxLoose = z
  .object({
    date: z.string().optional().nullable(),
    cleanName: z.string().optional().nullable(),
    rawText: z.string().optional().nullable(),
    amount: z.union([z.number(), z.string()]).optional().nullable(),
    category: z.string().optional().nullable(),
    installmentCurrent: z.union([z.number(), z.string()]).optional().nullable(),
    installmentTotal: z.union([z.number(), z.string()]).optional().nullable(),
  })
  .passthrough();

const ResultLoose = z
  .object({
    issuer: z.string().optional().nullable(),
    cardHint: z.string().optional().nullable(),
    referenceMonth: z.string().optional().nullable(),
    dueDate: z.string().optional().nullable(),
    invoiceTotal: z.union([z.number(), z.string()]).optional().nullable(),
    billingCycle: z.string().optional().nullable(),
    transactions: z.array(TxLoose).optional().nullable(),
  })
  .passthrough();

function toNumber(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v !== "string") return 0;
  let s = v.trim().replace(/[R$\s]/g, "");
  const hasComma = s.includes(",");
  const hasDot = s.includes(".");
  if (hasComma && hasDot) {
    if (s.lastIndexOf(",") > s.lastIndexOf(".")) {
      // BR: "1.234,56" -> "1234.56"
      s = s.replace(/\./g, "").replace(",", ".");
    } else {
      // US: "1,234.56" -> "1234.56"
      s = s.replace(/,/g, "");
    }
  } else if (hasComma) {
    // Only comma -> decimal separator (BR style "1234,56").
    s = s.replace(",", ".");
  }
  s = s.replace(/[^0-9.\-]/g, "");
  const n = parseFloat(s);
  return Number.isFinite(n) ? Math.abs(n) : 0;
}

function normalizeDate(v: unknown): string {
  if (typeof v !== "string") return new Date().toISOString().slice(0, 10);
  const iso = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const br = v.match(/^(\d{2})\/(\d{2})(?:\/(\d{2,4}))?/);
  if (br) {
    const yr = br[3]
      ? br[3].length === 2
        ? `20${br[3]}`
        : br[3]
      : String(new Date().getFullYear());
    return `${yr}-${br[2]}-${br[1]}`;
  }
  // "11 JUN 2026" or "4 MAI" (pt-BR abbreviated month)
  const PT_MONTHS: Record<string, string> = {
    jan: "01",
    fev: "02",
    mar: "03",
    abr: "04",
    mai: "05",
    jun: "06",
    jul: "07",
    ago: "08",
    set: "09",
    out: "10",
    nov: "11",
    dez: "12",
  };
  const pt = v
    .toLowerCase()
    .match(/^(\d{1,2})\s+([a-zç]{3})(?:\w*)?(?:\s+(\d{2,4}))?/);
  if (pt && PT_MONTHS[pt[2]]) {
    const dd = pt[1].padStart(2, "0");
    const mm = PT_MONTHS[pt[2]];
    const yr = pt[3]
      ? pt[3].length === 2
        ? `20${pt[3]}`
        : pt[3]
      : String(new Date().getFullYear());
    return `${yr}-${mm}-${dd}`;
  }
  const d = new Date(v);
  if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  return new Date().toISOString().slice(0, 10);
}

function normalizeCategory(v: unknown): (typeof CATEGORY_VALUES)[number] {
  if (typeof v !== "string") return "outros";
  const k = v.toLowerCase().trim();
  const parsed = CategoryEnum.safeParse(k);
  if (parsed.success) return parsed.data;
  if (k.includes("mercad") || k.includes("super")) return "mercado";
  if (k.includes("combust") || k.includes("posto")) return "combustivel";
  if (k.includes("restaur") || k.includes("food") || k.includes("ifood"))
    return "restaurantes";
  if (k.includes("saude") || k.includes("saúde") || k.includes("farm"))
    return "saude";
  if (k.includes("educ")) return "educacao";
  if (k.includes("assinat") || k.includes("subscr")) return "assinaturas";
  if (k.includes("transp") || k.includes("uber") || k.includes("99"))
    return "transporte";
  if (k.includes("lazer") || k.includes("entret")) return "lazer";
  if (k.includes("casa") || k.includes("home")) return "casa";
  return "outros";
}

function detectSourceId(
  _issuer?: string | null,
  _cardHint?: string | null,
  _filename?: string,
): string | undefined {
  // Always return undefined so the store creates a custom source from the issuer label.
  return undefined;
}

function inferReferenceMonth(
  refMonth?: string | null,
  dates: string[] = [],
): string {
  if (typeof refMonth === "string") {
    const m = refMonth.match(/(\d{4})-(\d{2})/);
    if (m) return `${m[1]}-${m[2]}`;
    const map: Record<string, string> = {
      janeiro: "01",
      fevereiro: "02",
      marco: "03",
      março: "03",
      abril: "04",
      maio: "05",
      junho: "06",
      julho: "07",
      agosto: "08",
      setembro: "09",
      outubro: "10",
      novembro: "11",
      dezembro: "12",
    };
    const lower = refMonth.toLowerCase();
    for (const [name, num] of Object.entries(map)) {
      if (lower.includes(name)) {
        const yr = lower.match(/(20\d{2})/);
        return `${yr?.[1] ?? new Date().getFullYear()}-${num}`;
      }
    }
  }
  if (dates.length) {
    // Fallback: usar o mês MÍNIMO entre as transações.
    // A competência da fatura é o período em que as compras foram feitas;
    // a primeira compra costuma representar o mês de competência correto,
    // enquanto datas mais recentes podem ser do ciclo seguinte.
    const months = dates
      .map((d) => d.slice(0, 7))
      .filter((m) => /^\d{4}-\d{2}$/.test(m))
      .sort();
    if (months.length) return months[0];
  }
  return new Date().toISOString().slice(0, 7);
}

const InputSchema = z.object({
  filename: z.string().min(1).max(255),
  mime: z.string().min(1).max(120),
  base64: z.string().min(1),
});

const SYSTEM = `Você é um analista financeiro brasileiro. Extraia TODAS as transações de despesa de faturas de cartão ou extratos bancários em PT-BR.
Identifique também o emissor da fatura (Nubank, Porto Seguro, Itaú, BTG, Bradesco, etc) e o mês de competência.

Regras:
- date no formato YYYY-MM-DD. Se o ano não estiver na linha, use o ano da fatura.
- amount em reais, sempre POSITIVO para despesas. Ignore pagamentos/créditos/estornos.
- ATENÇÃO ao formato numérico: alguns emissores usam estilo US ("9,232.47" = nove mil duzentos e trinta e dois e quarenta e sete centavos) e outros BR ("9.232,47"). Devolva sempre o valor correto em reais; nunca confunda separador de milhar com decimal.
- cleanName: nome do estabelecimento normalizado (ex: "PAO ACUCAR 1234 SP" -> "Pão de Açúcar").
- rawText: a linha original.
- category: uma de [mercado, combustivel, casa, lazer, restaurantes, saude, educacao, assinaturas, transporte, outros].
- Se houver parcela "3/12", preencha installmentCurrent/installmentTotal; senão null.
- issuer: nome do banco/emissor identificado.
- cardHint: bandeira ou final do cartão se aparecer.
- referenceMonth: COMPETÊNCIA da fatura no formato YYYY-MM. É o período em
  que as compras foram feitas — NÃO é o vencimento.
  SEMPRE extraia do CABEÇALHO do PDF/fatura. Procure por rótulos como
  "Competência", "Mês de Referência", "Reference Month", "Fatura de <mês>",
  ou "Período: DD/MM a DD/MM" (use o MÊS INICIAL do período).
  ⚠️ ATENÇÃO CRÍTICA — Competência vs Vencimento:
    • referenceMonth = competência (quando as compras aconteceram)
    • dueDate = vencimento (quando pagar a fatura) — quase SEMPRE em um mês diferente
    • Exemplo: cabeçalho "Competência: MAIO/2026" e "Vencimento: 10 JUN 2026"
      → referenceMonth = "2026-05", dueDate = "2026-06-10"
  NUNCA derive a competência do vencimento, nem da data mais recente das
  transações. Use SEMPRE o que está escrito no cabeçalho da fatura.
- invoiceTotal: SEMPRE devolva o total impresso no cabeçalho/topo da fatura (ex: "TOTAL R$ 9,232.47"), não a soma calculada. É o número mais importante.
- dueDate: data de VENCIMENTO da fatura no formato YYYY-MM-DD (ex: "11 JUN 2026" -> "2026-06-11"). É distinto da competência. null se não houver.
- billingCycle: período de referência das compras como string curta legível (ex: "04 MAI a 01 JUN" ou "REF 4 MAI A 1 JUN"). null se não houver.
- Se o arquivo não for legível, retorne {"transactions":[]}.

Responda APENAS com JSON válido, sem markdown, neste formato:
{"issuer":"Nubank","cardHint":"final 1234","referenceMonth":"2025-04","dueDate":"2025-05-11","billingCycle":"04 ABR a 01 MAI","invoiceTotal":1234.56,"transactions":[{"date":"YYYY-MM-DD","cleanName":"...","rawText":"...","amount":0,"category":"outros","installmentCurrent":null,"installmentTotal":null}]}`;

function extractJSON(raw: string): unknown {
  let cleaned = raw
    .replace(/^```json\s*/im, "")
    .replace(/^```\s*/im, "")
    .replace(/```\s*$/im, "")
    .trim();
  if (!cleaned.startsWith("{") && !cleaned.startsWith("[")) {
    const objStart = cleaned.indexOf("{");
    const arrStart = cleaned.indexOf("[");
    const isArray = arrStart !== -1 && (objStart === -1 || arrStart < objStart);
    const start = isArray ? arrStart : objStart;
    const end = isArray ? cleaned.lastIndexOf("]") : cleaned.lastIndexOf("}");
    if (start === -1 || end <= start)
      throw new Error("Resposta da IA sem JSON válido");
    cleaned = cleaned.slice(start, end + 1);
  }
  // Strip trailing commas before } or ]
  cleaned = cleaned.replace(/,(\s*[}\]])/g, "$1");
  try {
    return JSON.parse(cleaned);
  } catch {
    // Try to truncate to last complete object
    const lastBrace = Math.max(
      cleaned.lastIndexOf("}"),
      cleaned.lastIndexOf("]"),
    );
    if (lastBrace > 0) {
      const trimmed = cleaned
        .slice(0, lastBrace + 1)
        .replace(/,(\s*[}\]])/g, "$1");
      return JSON.parse(trimmed);
    }
    throw new Error("JSON inválido na resposta da IA");
  }
}

export const analyzeStatement = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((input: unknown) => InputSchema.parse(input))
  .handler(async ({ data }) => {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey)
      throw new Error(
        "Leitura de PDF precisa da IA: configure ANTHROPIC_API_KEY no servidor.",
      );
    const model = createAnthropic({ apiKey })(
      process.env.ANTHROPIC_MODEL || "claude-haiku-5-5",
    );

    const isPdf =
      data.mime.includes("pdf") || data.filename.toLowerCase().endsWith(".pdf");
    const isText = !isPdf;

    const userParts: Array<
      | { type: "text"; text: string }
      | { type: "file"; data: string; mediaType: string }
    > = [];

    if (isText) {
      let text = "";
      try {
        text = Buffer.from(data.base64, "base64").toString("utf-8");
      } catch {
        text = "";
      }
      if (!text.trim()) {
        return emptyResult(data.filename, "Arquivo vazio ou ilegível");
      }
      userParts.push({
        type: "text",
        text: `Arquivo: ${data.filename}\n\nConteúdo:\n${text.slice(0, 120_000)}\n\nExtraia as transações em JSON conforme o schema.`,
      });
    } else {
      userParts.push({
        type: "text",
        text: `Arquivo PDF: ${data.filename}. Extraia TODAS as transações de despesa em JSON conforme o schema.`,
      });
      userParts.push({
        type: "file",
        data: data.base64,
        mediaType: "application/pdf",
      });
    }

    try {
      const { text } = await generateText({
        model,
        system: SYSTEM,
        messages: [{ role: "user", content: userParts }],
        maxOutputTokens: 16000,
      });
      let parsed: unknown;
      try {
        parsed = extractJSON(text);
      } catch (e) {
        console.error("extractJSON failed:", e, "raw:", text.slice(0, 500));
        return emptyResult(data.filename, "IA retornou formato inválido");
      }
      const loose = ResultLoose.safeParse(parsed);
      const root = loose.success ? loose.data : { transactions: [] };
      const txs = (root.transactions ?? [])
        .map((t) => {
          const amount = toNumber(t.amount);
          if (!amount) return null;
          return {
            date: normalizeDate(t.date),
            cleanName:
              t.cleanName?.toString().trim() ||
              t.rawText?.toString().trim() ||
              "Sem descrição",
            rawText:
              t.rawText?.toString().trim() ||
              t.cleanName?.toString().trim() ||
              "",
            amount,
            category: normalizeCategory(t.category),
            installmentCurrent:
              t.installmentCurrent != null
                ? toNumber(t.installmentCurrent) || null
                : null,
            installmentTotal:
              t.installmentTotal != null
                ? toNumber(t.installmentTotal) || null
                : null,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      const sourceId = detectSourceId(
        root.issuer,
        root.cardHint,
        data.filename,
      );
      const referenceMonth = inferReferenceMonth(
        root.referenceMonth,
        txs.map((t) => t.date),
      );
      const invoiceTotal =
        toNumber(root.invoiceTotal) || txs.reduce((s, t) => s + t.amount, 0);
      const dueDate = root.dueDate ? normalizeDate(root.dueDate) : undefined;
      const billingCycle = root.billingCycle?.toString().trim() || undefined;

      return {
        transactions: txs,
        issuer: root.issuer?.toString().trim() || "Desconhecido",
        sourceId,
        referenceMonth,
        invoiceTotal,
        dueDate,
        billingCycle,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("429")) {
        throw new Error(
          "Limite de requisições atingido. Tente novamente em alguns segundos.",
        );
      }
      if (msg.includes("402")) {
        throw new Error(
          "Créditos de IA esgotados. Adicione créditos no workspace.",
        );
      }
      throw new Error(`Falha ao analisar arquivo: ${msg}`);
    }
  });

function emptyResult(filename: string, _note: string) {
  return {
    transactions: [] as Array<{
      date: string;
      cleanName: string;
      rawText: string;
      amount: number;
      category: (typeof CATEGORY_VALUES)[number];
      installmentCurrent: number | null;
      installmentTotal: number | null;
    }>,
    issuer: "Desconhecido",
    sourceId: detectSourceId(null, null, filename),
    referenceMonth: new Date().toISOString().slice(0, 7),
    invoiceTotal: 0,
    dueDate: undefined as string | undefined,
    billingCycle: undefined as string | undefined,
  };
}
