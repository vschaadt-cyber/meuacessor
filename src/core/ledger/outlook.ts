/**
 * "O dinheiro em conta cobre o que vence?" Função pura, testada em outlook.test.ts.
 *
 * Parte do saldo real das contas e desconta, dia a dia, o que já se sabe que vence. Nenhuma
 * entrada é presumida: a renda do dono varia, então o costume dos últimos meses vai separado.
 */
import { addDays, addMonths, type UpcomingItem } from "./home";
import { accountCashBalance } from "./sweep";
import type { LedgerAccount, LedgerEntry } from "./types";

/** Menos que um mês: cada cartão tem um só vencimento no período. */
export const OUTLOOK_DAYS = 27;
/** Vencimentos até estes dias depois do primeiro furo são o mesmo aperto (ex.: 10 e 11). */
const CLUSTER_DAYS = 5;
/** Diferença menor que esta não vira alerta. */
const MIN_GAP = 50;

export interface OutlookItem {
  date: string;
  description: string;
  /** Negativo = saída. */
  amount: number;
  /** Saldo depois deste item. */
  balance: number;
  /** Fatura ainda aberta: o valor pode subir até fechar. */
  partial: boolean;
}

export interface CashGap {
  /** Dia em que o saldo fica negativo. */
  startsOn: string;
  /** Último vencimento do aperto: o dinheiro precisa entrar até aqui. */
  by: string;
  /** Quanto precisa entrar até `by`. */
  missing: number;
  /** Tudo o que vence de hoje até `by`. */
  due: number;
  /** Mediana do que entrou no mesmo período dos últimos meses; null sem histórico. */
  usualIncome: number | null;
}

export interface CashOutlook {
  today: string;
  until: string;
  cash: number;
  items: OutlookItem[];
  out: number;
  /** Saldo depois de tudo o que se conhece até `until`. */
  end: number;
  gap: CashGap | null;
}

const c = (v: number) => Math.round(v * 100);

/** Mediana das entradas entre hoje e `by`, olhando o mesmo trecho dos 3 meses anteriores. */
function usualIncome(
  entries: LedgerEntry[],
  accountIds: Set<string>,
  today: string,
  by: string,
): number | null {
  const own = entries.filter(
    (e) =>
      accountIds.has(e.account_id) && !e.superseded && e.entity === "pessoal",
  );
  const first = own.reduce<string | null>(
    (m, e) => (!m || e.date < m ? e.date : m),
    null,
  );
  if (!first) return null;
  const totals: number[] = [];
  for (let k = 1; k <= 3; k++) {
    const from = addMonths(today, -k);
    const to = addMonths(by, -k);
    if (from < first) break;
    totals.push(
      own
        .filter(
          (e) =>
            e.flow === "income" &&
            e.amount > 0 &&
            e.category !== "ajustes" &&
            e.date >= from &&
            e.date <= to,
        )
        .reduce((s, e) => s + c(e.amount), 0),
    );
  }
  if (!totals.length) return null;
  totals.sort((a, b) => a - b);
  const mid = totals.length >> 1;
  return (
    Math.round(
      totals.length % 2 ? totals[mid] : (totals[mid - 1] + totals[mid]) / 2,
    ) / 100
  );
}

/** `upcoming` vem de upcomingItems(), já filtrado para o dinheiro pessoal. */
export function cashOutlook(
  accounts: LedgerAccount[],
  entries: LedgerEntry[],
  upcoming: UpcomingItem[],
  today: string,
): CashOutlook {
  const until = addDays(today, OUTLOOK_DAYS);
  const banks = accounts.filter(
    (a) =>
      a.kind === "bank" && a.active !== false && a.default_entity === "pessoal",
  );
  const ids = new Set(banks.map((a) => a.id));
  const start = banks.reduce((s, a) => s + c(accountCashBalance(a)), 0);

  let balance = start;
  let out = 0;
  const items: OutlookItem[] = upcoming
    .filter((u) => u.date >= today && u.date <= until)
    .sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount)
    .map((u) => {
      balance += c(u.amount);
      if (u.amount < 0) out -= c(u.amount);
      return {
        date: u.date,
        description: u.description,
        amount: u.amount,
        balance: balance / 100,
        partial: u.refId.startsWith("open:"),
      };
    });

  let gap: CashGap | null = null;
  const firstNegative = items.find((i) => i.balance < 0);
  if (firstNegative) {
    const limit = addDays(firstNegative.date, CLUSTER_DAYS);
    const worst = items
      .filter((i) => i.date >= firstNegative.date && i.date <= limit)
      .reduce((a, b) => (b.balance < a.balance ? b : a));
    if (-worst.balance >= MIN_GAP) {
      gap = {
        startsOn: firstNegative.date,
        by: worst.date,
        missing: -worst.balance,
        due:
          items
            .filter((i) => i.date <= worst.date && i.amount < 0)
            .reduce((s, i) => s - c(i.amount), 0) / 100,
        usualIncome: usualIncome(entries, ids, today, worst.date),
      };
    }
  }

  return {
    today,
    until,
    cash: start / 100,
    items,
    out: out / 100,
    end: balance / 100,
    gap,
  };
}
