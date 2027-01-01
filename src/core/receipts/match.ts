/** Acha o lançamento do banco que corresponde a uma notinha. Puro e conservador. */
import { dayDiff } from "@/core/budget/time";
import { tokens } from "@/core/merchant-match";

export type Payment = "credito" | "debito" | "pix" | "dinheiro" | "outro";

export interface ReceiptToMatch {
  merchant: string;
  issued_on: string;
  total: number;
  payment: Payment;
  installments: number;
}

export interface EntryCandidate {
  id: string;
  date: string;
  /** Negativo = saída. */
  amount: number;
  account_kind: "bank" | "card";
  description: string;
  installment_number: number | null;
  total_installments: number | null;
}

/** O banco pode lançar um dia antes (fuso) ou alguns dias depois (fim de semana). */
export const DAYS_BEFORE = 1;
export const DAYS_AFTER = 5;

const cents = (n: number) => Math.round(Math.abs(n) * 100);

function amountMatches(r: ReceiptToMatch, e: EntryCandidate): boolean {
  const parts = e.total_installments ?? 1;
  if (parts <= 1) {
    return r.installments <= 1 && cents(e.amount) === cents(r.total);
  }
  // Parcelado: o banco lança cada parcela; a nota fica na primeira. Centavos podem sobrar nela.
  return (
    (e.installment_number ?? 1) === 1 &&
    (r.installments <= 1 || r.installments === parts) &&
    Math.abs(cents(e.amount) * parts - cents(r.total)) <= parts
  );
}

const sharesName = (a: string, b: string) => {
  const set = new Set(tokens(b));
  return tokens(a).some((t) => set.has(t));
};

/** Lançamentos possíveis, já no meio de pagamento, no valor exato e no período. */
export function candidatesFor<T extends EntryCandidate>(
  r: ReceiptToMatch,
  entries: T[],
): T[] {
  if (r.payment === "dinheiro") return [];
  return entries.filter((e) => {
    if (e.amount >= 0) return false;
    if (r.payment === "credito" && e.account_kind !== "card") return false;
    if (
      (r.payment === "debito" || r.payment === "pix") &&
      e.account_kind !== "bank"
    )
      return false;
    const days = dayDiff(r.issued_on, e.date);
    return days >= -DAYS_BEFORE && days <= DAYS_AFTER && amountMatches(r, e);
  });
}

/** Um único candidato, ou o único com o nome da loja. null = nenhum ou dúvida. */
export function pickEntry<T extends EntryCandidate>(
  r: ReceiptToMatch,
  candidates: T[],
): T | null {
  if (candidates.length === 1) return candidates[0];
  const named = candidates.filter((c) => sharesName(r.merchant, c.description));
  return named.length === 1 ? named[0] : null;
}
