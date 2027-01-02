/**
 * Normalização de fluxo e categoria inicial de um lançamento vindo da Pluggy.
 * Função pura, aplicada ANTES das regras do usuário e da IA.
 */

export type NormalizedFlow = "expense" | "income" | "transfer" | "card_payment" | "investment";

export interface NormalizeResult {
  flow: NormalizedFlow;
  /** valor já com sinal de exibição (negativo = saída) */
  amount: number;
  /** slug da categoria quando houver mapeamento confiável */
  category: string | null;
  status: "review" | "classified";
}

export interface NormalizeRaw {
  category?: string | null;
  paymentData?: {
    receiver?: { documentNumber?: { value?: string | null } | null; name?: string | null } | null;
  } | null;
  [k: string]: unknown;
}

/** CNPJ da Nu Pagamentos (pagamento de fatura do Nubank via PIX). */
export const NU_PAGAMENTOS_CNPJ = "18236120000158";

/** raw.category da Pluggy -> slug de categoria de gasto. */
export const PLUGGY_CATEGORY_MAP: Record<string, string> = {
  groceries: "mercado",
  "eating out": "restaurantes",
  "food delivery": "restaurantes",
  "gas stations": "combustivel",
  pharmacy: "saude",
  healthcare: "saude",
  wellness: "saude",
  "wellness and fitness": "saude",
  "sports practice": "saude",
  "taxi and ride-hailing": "transporte",
  "tolls and in vehicle payment": "transporte",
  parking: "transporte",
  "vehicle maintenance": "transporte",
  automotive: "transporte",
  "car rental": "transporte",
  clothing: "cat_compras_roupas",
  shopping: "compras",
  electronics: "compras",
  houseware: "casa",
  housing: "casa",
  internet: "casa",
  "digital services": "assinaturas",
  "video streaming": "assinaturas",
  services: "servicos",
  insurance: "servicos",
  accomodation: "viagem",
  travel: "viagem",
  tickets: "lazer",
  "cinema, theater and concerts": "lazer",
  school: "educacao",
  "pet supplies and vet": "pets",
  "kids and toys": "filhos",
  donations: "doacoes",
  "tax on financial operations": "tarifas",
  "credit card fees": "tarifas",
  // Categorias em português (como a Pierre Finance entrega)
  supermercado: "mercado",
  "restaurantes, bares e lanchonetes": "restaurantes",
  "delivery de alimentos": "restaurantes",
  "postos de gasolina": "combustivel",
  farmácia: "saude",
  saúde: "saude",
  "táxi e transporte privado urbano": "transporte",
  estacionamentos: "transporte",
  pedágio: "transporte",
  vestuário: "cat_compras_roupas",
  compras: "compras",
  eletrônicos: "compras",
  "utensílios para casa": "casa",
  moradia: "casa",
  "serviços digitais": "assinaturas",
  serviços: "servicos",
  seguros: "servicos",
  hospedagem: "viagem",
  viagens: "viagem",
  bilhetes: "lazer",
  educação: "educacao",
  papelaria: "educacao",
  "pet shops e veterinários": "pets",
  doações: "doacoes",
  "tarifas bancárias": "tarifas",
};

/** Categorias do provedor que indicam transferência entre contas do mesmo titular. */
const SAME_PERSON_CATEGORIES = ["same person transfer", "transferência mesma titularidade"];
/** Categorias do provedor que indicam pagamento de fatura de cartão. */
const CARD_PAYMENT_CATEGORIES = ["credit card payment", "pagamento de cartão de crédito"];

function up(s: string | null | undefined): string {
  return (s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .trim();
}

function digits(s: string | null | undefined): string {
  return (s ?? "").replace(/\D+/g, "");
}

export function mapPluggyCategory(raw: NormalizeRaw | null | undefined): string | null {
  const key = (raw?.category ?? "").trim().toLowerCase();
  if (!key) return null;
  return PLUGGY_CATEGORY_MAP[key] ?? null;
}

function isNubank(accountName: string | null | undefined): boolean {
  return /NUBANK|NU PAGAMENTOS/.test(up(accountName));
}

export function normalizeFlowAndCategory(
  kind: "bank" | "card",
  amount: number,
  descriptionRaw: string | null | undefined,
  raw: NormalizeRaw | null | undefined,
  accountName?: string | null,
): NormalizeResult {
  const text = up(descriptionRaw);
  const pluggyCategory = raw?.category ?? null;
  const done = (flow: NormalizedFlow, value: number, category: string | null): NormalizeResult => ({
    flow,
    amount: value,
    category,
    status: flow === "expense" || flow === "income" ? (category ? "classified" : "review") : "classified",
  });

  // ---- cartão: positivo = compra, negativo = pagamento da fatura ----
  if (kind === "card") {
    if (amount < 0) return done("card_payment", Math.abs(amount), null);
    return done("expense", -Math.abs(amount), mapPluggyCategory(raw));
  }

  // ---- conta bancária ----
  // Pagamento de fatura de cartão
  const receiverDoc = digits(raw?.paymentData?.receiver?.documentNumber?.value);
  if (/BOLETO INTERCREDIS/.test(text) || receiverDoc === NU_PAGAMENTOS_CNPJ) {
    return done("card_payment", amount, null);
  }
  if (
    // "GASTOS CARTAO DE CREDITO" é como o Bradesco debita a fatura: as compras já contaram.
    /PAGAMENTO.*(CART|FATURA)|PAGTO.*CART|PAGAMENTO-BOLETO|^GASTOS CARTAO DE CREDITO/.test(text) ||
    CARD_PAYMENT_CATEGORIES.includes((pluggyCategory ?? "").toLowerCase())
  ) {
    return done("card_payment", amount, null);
  }

  // Estornos e ajustes
  if (/DEVOL\.?\s?CHEQUE|ESTORNO/.test(text)) {
    return done(amount >= 0 ? "income" : "expense", amount, "ajustes");
  }

  // Depósitos em cheque ou dinheiro são receita, mesmo quando o banco marca como
  // "mesma titularidade" (Sicoob). A liberação de depósito bloqueado repete um
  // depósito já contado e continua como transferência logo abaixo.
  if (amount > 0 && /^DEP\.?\s*(CHEQUE|DINHEIRO)/.test(text)) {
    return done("income", amount, null);
  }

  // Transferências entre contas do próprio titular / saques / desbloqueios
  if (
    /MESMA TIT/.test(text) ||
    /^SAQUE/.test(text) ||
    /LIBERACAO DE DEPOSITO BLOQUEADO/.test(text) ||
    SAME_PERSON_CATEGORIES.includes((pluggyCategory ?? "").toLowerCase())
  ) {
    return done("transfer", amount, null);
  }

  // Nubank: "Transferência enviada" é gasto, "Transferência Recebida" é entrada,
  // salvo quando a própria Pluggy marca como transferência entre contas do titular.
  if (isNubank(accountName) && /^TRANSFERENCIA (ENVIADA|RECEBIDA)/.test(text)) {
    if (SAME_PERSON_CATEGORIES.includes((pluggyCategory ?? "").toLowerCase())) return done("transfer", amount, null);
    if (/^TRANSFERENCIA ENVIADA/.test(text)) return done("expense", amount, mapPluggyCategory(raw));
    return done("income", amount, null);
  }

  // Aplicações e resgates
  if (/APLICA|RESGATE|RDC|POUPAN|INVESTIM|RENDIMENTO/.test(text)) return done("investment", amount, null);

  // Demais transferências explícitas
  if (/\bTRANSFER|\bTED\b|\bDOC\b/.test(text)) return done("transfer", amount, null);

  if (amount > 0) return done("income", amount, null);
  return done("expense", amount, mapPluggyCategory(raw));
}
