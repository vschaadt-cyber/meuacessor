/**
 * Helper puro de apresentação de lançamentos bancários.
 * Não grava nada: apenas transforma texto bruto em algo legível na tela.
 */

export interface EntryRawDisplay {
  operationType?: string | null;
  paymentMethod?: string | null;
  receiverName?: string | null;
  payerName?: string | null;
  businessName?: string | null;
  descriptionRaw?: string | null;
}

export interface DisplayInput {
  description?: string | null;
  description_raw?: string | null;
  amount: number;
  raw?: EntryRawDisplay | null;
}

export interface EntryDisplay {
  /** Nome legível do estabelecimento/pessoa. */
  name: string;
  /** Texto principal já montado (com "PIX • " quando aplicável). */
  label: string;
  isPix: boolean;
  /** "Enviado" | "Recebido" | null */
  direction: "Enviado" | "Recebido" | null;
  /** Texto original completo, para auditoria (title/tooltip). */
  title: string;
}

const NOISY_PREFIXES = [
  /^transfer[eê]ncia\s+(enviada|recebida)\s*[|:-]?\s*/i,
  /^pix\s+(emitido|recebido)[^|]*\|?\s*/i,
  /^pagamento\s+efetuado\s*[|:-]?\s*/i,
  /^compra\s+(com\s+)?cart[aã]o\s*[|:-]?\s*/i,
  /^d[eé]bito\s+autom[aá]tico\s*[|:-]?\s*/i,
];

const KEEP_UPPER = new Set(["LTDA", "ME", "EPP", "SA", "S/A", "CNPJ", "CPF", "PIX", "II", "III", "IV"]);
const SMALL = new Set(["de", "da", "do", "das", "dos", "e", "em", "no", "na"]);

function stripAccents(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/** Parece documento/conta/identificador e nunca deve virar nome. */
export function looksLikeDocument(value: string): boolean {
  const v = value.trim();
  if (!v) return true;
  if (/\*/.test(v)) return true;
  if (/^[\d\s.\-/]+$/.test(v)) return true;
  if (/\d{3}\.\d{3}\.\d{3}/.test(v)) return true;
  if (/\d{2}\.\d{3}\.\d{3}\/\d{4}/.test(v)) return true;
  if (/\b\d{11,}\b/.test(v)) return true;
  const letters = v.replace(/[^a-zA-ZÀ-ÿ]/g, "").length;
  return letters < 3;
}

export function titleCaseName(value: string): string {
  const raw = value.trim().replace(/\s+/g, " ");
  if (!raw) return raw;
  // Só normaliza quando está majoritariamente em caixa alta.
  const upper = raw.replace(/[^A-ZÀ-Ý]/g, "").length;
  const lower = raw.replace(/[^a-zà-ÿ]/g, "").length;
  if (lower > upper) return raw;
  return raw
    .split(" ")
    .map((word, i) => {
      const bare = word.replace(/[^\wÀ-ÿ/]/g, "");
      if (KEEP_UPPER.has(bare.toUpperCase())) return bare.toUpperCase();
      const low = stripAccents(word).toLowerCase();
      if (i > 0 && SMALL.has(low)) return word.toLowerCase();
      return word
        .toLowerCase()
        .replace(/(^|[\s'’-])([\p{L}])/gu, (_m, p, c: string) => p + c.toUpperCase());
    })
    .join(" ");
}

function stripNoise(value: string): string {
  let out = value.trim();
  for (const re of NOISY_PREFIXES) out = out.replace(re, "");
  out = out.replace(/\|@\s*$/, "").replace(/@\s*$/, "");
  return out.trim();
}

/** Última parte depois do pipe que pareça nome. */
function fromPipes(value: string): string | null {
  const parts = value
    .split("|")
    .map((p) => p.trim())
    .filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = stripNoise(parts[i]!);
    if (p && !looksLikeDocument(p)) return p;
  }
  return null;
}

function isPixText(s: string) {
  return /\bpix\b/i.test(s);
}

export function entryDisplay(entry: DisplayInput): EntryDisplay {
  const raw = entry.raw ?? {};
  const description = (entry.description ?? "").trim();
  const descriptionRaw = (entry.description_raw ?? raw.descriptionRaw ?? "").trim();
  const title = descriptionRaw || description;
  const haystack = `${description} ${descriptionRaw} ${raw.operationType ?? ""} ${raw.paymentMethod ?? ""}`;

  const isPix =
    /^pix$/i.test((raw.operationType ?? "").trim()) ||
    /^pix$/i.test((raw.paymentMethod ?? "").trim()) ||
    isPixText(haystack);

  const direction: EntryDisplay["direction"] = /recebid/i.test(haystack)
    ? "Recebido"
    : /enviad|emitid/i.test(haystack) || entry.amount < 0
      ? "Enviado"
      : "Recebido";

  // Depósito por cheque (fallback legível) — só quando a descrição não foi corrigida à mão.
  const isCheque = /dep\s*cheque/i.test(description) || /dep\s*cheque/i.test(descriptionRaw);

  const cleanDescription = stripNoise(description);
  const descriptionIsClean =
    cleanDescription.length > 0 &&
    !description.includes("|") &&
    cleanDescription.toLowerCase() === description.toLowerCase() &&
    !looksLikeDocument(cleanDescription) &&
    !/dep\s*cheque/i.test(cleanDescription);

  let name: string;
  if (descriptionIsClean) {
    name = titleCaseName(cleanDescription);
  } else if (isCheque) {
    name = "Depósito por cheque";
  } else {
    const candidates = [
      raw.receiverName,
      raw.payerName,
      raw.businessName,
      fromPipes(description),
      fromPipes(descriptionRaw),
      stripNoise(description),
      stripNoise(descriptionRaw),
    ];
    const found = candidates
      .map((c) => (c ?? "").trim())
      .find((c) => c.length > 0 && !looksLikeDocument(c));
    name = found
      ? titleCaseName(found)
      : isPix
        ? "Destinatário não informado"
        : titleCaseName(cleanDescription || descriptionRaw || "Lançamento");
  }

  const label = isPix ? `PIX • ${name}` : name;
  return { name, label, isPix, direction: isPix ? direction : null, title };
}
