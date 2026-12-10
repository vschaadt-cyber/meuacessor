/**
 * Conciliação conservadora de pagamentos de fatura (função pura).
 *
 * Regras:
 * - Só evidências FULL_PAYMENT contam; OTHER_PAYMENT, estornos e IOF são ignorados.
 * - O payload de uma fatura costuma listar o pagamento da fatura ANTERIOR, então o
 *   pagamento é procurado em TODAS as faturas do mesmo usuário/conta, nunca pela
 *   fatura onde apareceu nem por bill_id de transação.
 * - Casamento exige valor idêntico em CENTAVOS ao total positivo da fatura e
 *   paymentDate no mesmo mês do due_date da fatura alvo.
 * - Precisa ser único nos dois sentidos (um pagamento ↔ uma fatura).
 * - Evidências são deduplicadas pelo id do pagamento; ids conflitantes são descartados.
 * - Sem evidência, o estado anterior é preservado: nunca reabre fatura já quitada.
 */

export interface RawPayment {
  id?: unknown;
  amount?: unknown;
  valueType?: unknown;
  paymentDate?: unknown;
}

export interface ReconcileBill {
  id: string;
  accountId: string;
  dueDate: string | null;
  total: number;
  /** Estado já gravado (nunca é revertido por falta de evidência). */
  paid?: boolean;
  paidAt?: string | null;
  payments?: RawPayment[] | null;
}

export interface ReconcileResult {
  paid: boolean;
  paidAt: string | null;
  /** true quando a mudança veio de uma evidência nova desta conciliação. */
  confirmed: boolean;
  paymentId?: string;
}

interface Evidence {
  id: string;
  cents: number;
  month: string;
  date: string;
}

export function cents(v: number): number {
  return Math.round(Number(v) * 100);
}

function isoDate(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = v.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

/** Evidências válidas (FULL_PAYMENT), deduplicadas por id; ids conflitantes são rejeitados. */
export function collectEvidence(bills: ReconcileBill[]): Map<string, Evidence> {
  const byId = new Map<string, Evidence>();
  const conflicting = new Set<string>();

  for (const b of bills) {
    for (const p of b.payments ?? []) {
      if (String(p?.valueType ?? "") !== "FULL_PAYMENT") continue;
      const id = typeof p?.id === "string" ? p.id : null;
      const amount = Number(p?.amount);
      const date = isoDate(p?.paymentDate);
      if (!id || !Number.isFinite(amount) || amount <= 0 || !date) continue;

      const ev: Evidence = { id, cents: cents(amount), month: date.slice(0, 7), date };
      const prev = byId.get(id);
      if (!prev) {
        byId.set(id, ev);
        continue;
      }
      if (prev.cents !== ev.cents || prev.date !== ev.date) conflicting.add(id);
    }
  }
  for (const id of conflicting) byId.delete(id);
  return byId;
}

/** Concilia todas as faturas de um usuário/conta. Chave do retorno: id da fatura. */
export function reconcileBillPayments(bills: ReconcileBill[]): Map<string, ReconcileResult> {
  const out = new Map<string, ReconcileResult>();
  for (const b of bills) {
    out.set(b.id, { paid: Boolean(b.paid), paidAt: b.paidAt ?? null, confirmed: false });
  }

  // Concilia por conta: pagamentos de uma conta nunca quitam fatura de outra.
  const byAccount = new Map<string, ReconcileBill[]>();
  for (const b of bills) byAccount.set(b.accountId, [...(byAccount.get(b.accountId) ?? []), b]);

  for (const accountBills of byAccount.values()) {
    const evidence = collectEvidence(accountBills);

    // candidatos nos dois sentidos
    const billCandidates = new Map<string, Evidence[]>();
    const paymentCandidates = new Map<string, string[]>();

    for (const b of accountBills) {
      if (!b.dueDate || !(b.total > 0)) continue;
      const dueMonth = b.dueDate.slice(0, 7);
      const target = cents(b.total);
      for (const ev of evidence.values()) {
        if (ev.cents !== target) continue;
        if (ev.month !== dueMonth) continue;
        billCandidates.set(b.id, [...(billCandidates.get(b.id) ?? []), ev]);
        paymentCandidates.set(ev.id, [...(paymentCandidates.get(ev.id) ?? []), b.id]);
      }
    }

    for (const [billId, evs] of billCandidates) {
      if (evs.length !== 1) continue; // ambíguo: não quita
      const ev = evs[0];
      if ((paymentCandidates.get(ev.id) ?? []).length !== 1) continue; // pagamento serve a 2+ faturas
      out.set(billId, { paid: true, paidAt: ev.date, confirmed: true, paymentId: ev.id });
    }
  }

  return out;
}

/** Mês contábil da fatura: sempre o vencimento quando existir. */
export function billMonth(b: { due_date?: string | null; reference_month: string }): string {
  return b.due_date ? b.due_date.slice(0, 7) : b.reference_month;
}
