/**
 * Tela Início: funções puras que respondem "quanto tenho, quanto devo, o que vence".
 * Testadas em home.test.ts.
 */
import { bucketOf, displayAccountName } from "./cash";
import { entryDisplay } from "./display";
import { accountCashBalance } from "./sweep";
import type { LedgerAccount, LedgerBill, LedgerEntry } from "./types";

// ---------------------------------------------------------------------------
// Bancos

export interface BankBrand {
  key: string;
  name: string;
  color: string;
  initials: string;
}

const BRANDS: { re: RegExp; key: string; name: string; color: string; initials: string }[] = [
  { re: /nubank|nu pagamentos/, key: "nubank", name: "Nubank", color: "#820ad1", initials: "Nu" },
  { re: /sicoob/, key: "sicoob", name: "Sicoob", color: "#00a091", initials: "Si" },
  { re: /bradesco/, key: "bradesco", name: "Bradesco", color: "#cc092f", initials: "Br" },
  { re: /porto/, key: "porto", name: "Porto Bank", color: "#0b5fd6", initials: "Po" },
  { re: /itau|itaú/, key: "itau", name: "Itaú", color: "#ec7000", initials: "It" },
  { re: /inter\b|banco inter/, key: "inter", name: "Inter", color: "#ff7a00", initials: "In" },
  { re: /santander/, key: "santander", name: "Santander", color: "#ec0000", initials: "Sa" },
  { re: /caixa/, key: "caixa", name: "Caixa", color: "#005ca9", initials: "Cx" },
  { re: /banco do brasil|\bbb\b/, key: "bb", name: "Banco do Brasil", color: "#e0b400", initials: "BB" },
  { re: /c6/, key: "c6", name: "C6 Bank", color: "#242424", initials: "C6" },
  { re: /mercado pago/, key: "mercadopago", name: "Mercado Pago", color: "#00a1e4", initials: "MP" },
  { re: /xp\b/, key: "xp", name: "XP", color: "#111111", initials: "XP" },
];

function norm(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export function bankBrand(account: Pick<LedgerAccount, "name" | "institution">): BankBrand {
  const hay = norm(`${account.institution ?? ""} ${account.name ?? ""}`);
  const hit = BRANDS.find((b) => b.re.test(hay));
  if (hit) return { key: hit.key, name: hit.name, color: hit.color, initials: hit.initials };
  const name = displayAccountName(account.institution || account.name);
  return { key: norm(name), name, color: "#475569", initials: name.slice(0, 2) };
}

export interface BankGroup {
  brand: BankBrand;
  balance: number;
  accountIds: string[];
}

/** Saldo por banco (somente contas bancárias ativas), maior saldo primeiro. */
export function bankGroups(accounts: LedgerAccount[]): BankGroup[] {
  const map = new Map<string, BankGroup>();
  for (const a of accounts) {
    if (a.kind !== "bank" || a.active === false) continue;
    const brand = bankBrand(a);
    const g = map.get(brand.key) ?? { brand, balance: 0, accountIds: [] };
    g.balance += accountCashBalance(a);
    g.accountIds.push(a.id);
    map.set(brand.key, g);
  }
  return [...map.values()].sort((x, y) => y.balance - x.balance || x.brand.name.localeCompare(y.brand.name));
}

// ---------------------------------------------------------------------------
// Datas

export function addMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function lastDayOf(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(last).padStart(2, "0")}`;
}

// ---------------------------------------------------------------------------
// Cartões

export interface CardSummary {
  account: LedgerAccount;
  brand: BankBrand;
  /** Fatura do próximo vencimento; null quando não há dados para saber. */
  monthBill: number | null;
  /** true: total da fatura fechada, vindo do banco. false: soma parcial do que já chegou. */
  billClosed: boolean;
  /** Tudo o que se deve no cartão hoje, com as parcelas dos próximos meses. */
  totalOwed: number;
  /** Próximo vencimento estimado (pode ser null sem histórico). */
  nextDue: string | null;
  limit: number | null;
  used: number | null;
  available: number | null;
  usedPct: number | null;
  /** Fatura fechada que vence a partir de hoje e ainda não foi paga. */
  closedUnpaid: LedgerBill | null;
}

const isRefund = (e: LedgerEntry) => /ESTORNO|DEVOLUCAO|CANCELAMENTO|IOF DE VOLTA/i.test(norm(`${e.description_raw ?? ""} ${e.description}`));
const cents = (v: number) => Math.round(Math.abs(v) * 100);

/**
 * Soma das compras de uma fatura que ainda não fechou. `closingMonth` é o mês em que ela fecha.
 * Alguns bancos (Sicoob) não mandam a parcela seguinte de uma compra antiga: ela é
 * projetada a partir da fatura anterior, sem repetir a que já tiver chegado.
 */
export function openBillEstimate(entries: LedgerEntry[], accountId: string, closingMonth: string): number | null {
  const own = entries.filter((e) => e.account_id === accountId && !e.superseded && e.bill_forecast);
  const current = own.filter((e) => e.bill_forecast === closingMonth);
  const previousMonth = addMonths(`${closingMonth}-01`, -1).slice(0, 7);
  const previous = own.filter((e) => e.bill_forecast === previousMonth && e.amount < 0);
  let total = 0;
  for (const e of current) {
    if (e.amount < 0) total += cents(e.amount);
    else if (isRefund(e)) total -= cents(e.amount); // pagamento da fatura anterior não abate esta
  }
  const arrived = current.filter((e) => e.amount < 0 && (e.installment_number ?? 0) > 1);
  let projected = 0;
  for (const e of previous) {
    const n = e.installment_number ?? 0;
    const of = e.total_installments ?? 0;
    if (n < 1 || n >= of) continue;
    // a primeira parcela costuma diferir das outras em centavos
    const hit = arrived.findIndex(
      (a) => a.installment_number === n + 1 && a.total_installments === of && Math.abs(cents(a.amount) - cents(e.amount)) <= 10,
    );
    if (hit >= 0) arrived.splice(hit, 1);
    else {
      total += cents(e.amount);
      projected++;
    }
  }
  return current.length || projected ? Math.max(0, total) / 100 : null;
}

const monthIndex = (iso: string) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7));

export function cardSummaries(
  accounts: LedgerAccount[],
  bills: LedgerBill[],
  entries: LedgerEntry[],
  today: string,
): CardSummary[] {
  return accounts
    .filter((a) => a.kind === "card" && a.active !== false)
    .map((a) => {
      const own = bills.filter((b) => b.account_id === a.id && !b.superseded && b.due_date);
      const closedUnpaid =
        own
          .filter((b) => !b.paid && (b.due_date as string) >= today)
          .sort((x, y) => (x.due_date as string).localeCompare(y.due_date as string))[0] ?? null;
      const lastDue = own.map((b) => b.due_date as string).sort().pop() ?? null;
      let nextDue: string | null = null;
      if (lastDue) {
        nextDue = lastDue;
        while (nextDue < today) nextDue = addMonths(nextDue, 1);
        // Se a última fatura conhecida já está paga, a aberta vence no mês seguinte.
        const last = own.find((b) => b.due_date === lastDue);
        if (nextDue === lastDue && last?.paid) nextDue = addMonths(lastDue, 1);
      } else if (a.due_day) {
        const month = today.slice(0, 7);
        nextDue = `${month}-${String(a.due_day).padStart(2, "0")}`;
        if (nextDue < today) nextDue = addMonths(nextDue, 1);
      }
      const totalOwed = Math.abs(a.balance ?? 0);
      const closed = own.find((b) => b.due_date === nextDue && !b.paid) ?? null;
      let monthBill: number | null = closed ? Math.abs(closed.total) : null;
      if (!closed && nextDue) {
        // Há cartão que fecha no mês do vencimento e cartão que fecha no mês anterior.
        const ref = own.filter((b) => b.closing_date).sort((x, y) => (y.due_date as string).localeCompare(x.due_date as string))[0];
        const offset = ref ? monthIndex(ref.closing_date as string) - monthIndex(ref.due_date as string) : 0;
        const closingMonth = addMonths(`${nextDue.slice(0, 7)}-01`, offset).slice(0, 7);
        const estimate = openBillEstimate(entries, a.id, closingMonth);
        // a fatura nunca passa do total devido
        if (estimate != null) monthBill = a.balance != null ? Math.min(estimate, totalOwed) : estimate;
        else if (totalOwed === 0) monthBill = 0;
      }
      const limit = a.credit_limit ?? null;
      const available = a.available_limit ?? null;
      const used = limit != null && available != null ? Math.max(0, limit - available) : null;
      const usedPct = limit && used != null ? Math.min(100, (used / limit) * 100) : null;
      return {
        account: a,
        brand: bankBrand(a),
        monthBill,
        billClosed: closed != null,
        totalOwed,
        nextDue,
        limit,
        used,
        available,
        usedPct,
        closedUnpaid,
      };
    })
    .sort((x, y) => (y.monthBill ?? y.totalOwed) - (x.monthBill ?? x.totalOwed));
}

// ---------------------------------------------------------------------------
// Meio de pagamento

export type PaymentMethod = "pix" | "card" | "boleto" | "transfer" | "fee" | "other";

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  pix: "Pix",
  card: "Cartão",
  boleto: "Boleto",
  transfer: "Transferência",
  fee: "Tarifa",
  other: "Outros",
};

export function paymentMethod(e: LedgerEntry, accountKind: "bank" | "card"): PaymentMethod {
  if (accountKind === "card") return "card";
  const op = (e.raw?.operationType ?? "").toUpperCase();
  const pm = (e.raw?.paymentMethod ?? "").toUpperCase();
  if (op === "PIX" || pm === "PIX") return "pix";
  if (op === "BOLETO" || pm === "BOLETO") return "boleto";
  if (op === "CARTAO" || op === "PAGAMENTO_FATURA") return "card";
  if (op.includes("TARIFA")) return "fee";
  if (op === "TED" || op === "DOC" || op.startsWith("TRANSFERENCIA") || pm === "TED" || pm === "TEF") return "transfer";
  const text = `${e.description} ${e.description_raw ?? ""}`;
  if (/\bpix\b/i.test(text)) return "pix";
  if (/boleto/i.test(text)) return "boleto";
  if (/\b(ted|doc|transf)/i.test(text)) return "transfer";
  if (/tarifa/i.test(text)) return "fee";
  return "other";
}

// ---------------------------------------------------------------------------
// Pix do mês

export interface PixCounterpart {
  name: string;
  total: number;
  count: number;
}

export interface PixSummary {
  received: number;
  sent: number;
  receivedCount: number;
  sentCount: number;
  topSent: PixCounterpart[];
  topReceived: PixCounterpart[];
  rows: LedgerEntry[];
}

/** Pix das contas bancárias no mês, sem transferências entre contas próprias nem aplicações. */
export function pixSummary(
  entries: LedgerEntry[],
  accounts: LedgerAccount[],
  month: string,
  today: string,
): PixSummary {
  const kind = new Map(accounts.map((a) => [a.id, a.kind]));
  const out: PixSummary = { received: 0, sent: 0, receivedCount: 0, sentCount: 0, topSent: [], topReceived: [], rows: [] };
  const sent = new Map<string, PixCounterpart>();
  const recv = new Map<string, PixCounterpart>();
  for (const e of entries) {
    const k = kind.get(e.account_id) ?? "bank";
    if (e.superseded || k !== "bank" || e.date.slice(0, 7) !== month || e.date > today) continue;
    if (e.flow === "transfer" || e.flow === "investment") continue;
    if (paymentMethod(e, k) !== "pix") continue;
    out.rows.push(e);
    const name = entryDisplay(e).name.replace(/^@+/, "").trim() || "Sem nome";
    const v = Math.abs(e.amount);
    const bucket = e.amount < 0 ? sent : recv;
    if (e.amount < 0) {
      out.sent += v;
      out.sentCount++;
    } else {
      out.received += v;
      out.receivedCount++;
    }
    const c = bucket.get(name) ?? { name, total: 0, count: 0 };
    c.total += v;
    c.count++;
    bucket.set(name, c);
  }
  const top = (m: Map<string, PixCounterpart>) => [...m.values()].sort((a, b) => b.total - a.total).slice(0, 5);
  out.topSent = top(sent);
  out.topReceived = top(recv);
  return out;
}

// ---------------------------------------------------------------------------
// Fluxo do mês e saldo dia a dia

export interface UpcomingItem {
  date: string;
  description: string;
  amount: number; // negativo = saída
  kind: "fatura" | "recorrente" | "previsto";
  refId: string;
}

export interface FlowPoint {
  date: string;
  day: number;
  /** Resultado acumulado do mês (recebido - pago) até o dia. */
  realized: number | null;
  projected: number | null;
}

export interface MonthFlow {
  /** Saldo atual das contas (ou do último dia, se o mês já passou). */
  current: number;
  received: number;
  paid: number;
  result: number;
  upcomingIn: number;
  upcomingOut: number;
  projectedResult: number;
  projectedEnd: number;
  series: FlowPoint[];
}

/**
 * Fluxo do mês por caixa: o que entrou e saiu das contas bancárias, acumulado dia a dia,
 * e depois de hoje o que está previsto. Transferências entre contas e aplicações ficam fora
 * do resultado, mas o saldo atual é o real das contas.
 */
export function monthFlow(
  entries: LedgerEntry[],
  accounts: LedgerAccount[],
  month: string,
  today: string,
  upcoming: UpcomingItem[],
): MonthFlow {
  const bankIds = new Set(accounts.filter((a) => a.kind === "bank" && a.active !== false).map((a) => a.id));
  const now = accounts.filter((a) => bankIds.has(a.id)).reduce((s, a) => s + accountCashBalance(a), 0);

  const first = `${month}-01`;
  const last = lastDayOf(month);
  const until = today < last ? today : last;

  const delta = new Map<string, number>();
  let afterMonth = 0; // movimento entre o fim do mês e hoje (mês passado)
  let received = 0;
  let paid = 0;
  for (const e of entries) {
    if (e.superseded || !bankIds.has(e.account_id) || e.date > today) continue;
    if (e.date > last) {
      afterMonth += e.amount;
      continue;
    }
    if (e.date < first) continue;
    const b = bucketOf(e, "bank");
    if (b === "income") received += Math.abs(e.amount);
    else if (b === "expense") paid += Math.abs(e.amount);
    else continue;
    delta.set(e.date, (delta.get(e.date) ?? 0) + (b === "income" ? Math.abs(e.amount) : -Math.abs(e.amount)));
  }
  const current = now - afterMonth;

  const future = upcoming.filter((u) => u.date > today && u.date >= first && u.date <= last);
  const upcomingIn = future.filter((u) => u.amount > 0).reduce((s, u) => s + u.amount, 0);
  const upcomingOut = future.filter((u) => u.amount < 0).reduce((s, u) => s - u.amount, 0);
  const fDelta = new Map<string, number>();
  for (const u of future) fDelta.set(u.date, (fDelta.get(u.date) ?? 0) + u.amount);

  const series: FlowPoint[] = [];
  let acc = 0;
  for (let d = first; d <= last; d = addDays(d, 1)) {
    const day = Number(d.slice(8, 10));
    if (d <= until) {
      acc += delta.get(d) ?? 0;
      series.push({ date: d, day, realized: round2(acc), projected: d === until && until < last ? round2(acc) : null });
    } else {
      acc += fDelta.get(d) ?? 0;
      series.push({ date: d, day, realized: null, projected: round2(acc) });
    }
  }

  const result = received - paid;
  return {
    current: round2(current),
    received: round2(received),
    paid: round2(paid),
    result: round2(result),
    upcomingIn: round2(upcomingIn),
    upcomingOut: round2(upcomingOut),
    projectedResult: round2(result + upcomingIn - upcomingOut),
    projectedEnd: round2(current + upcomingIn - upcomingOut),
    series,
  };
}

function round2(v: number) {
  return Math.round(v * 100) / 100;
}

// ---------------------------------------------------------------------------
// O que vem pela frente

export interface MonthBillLike {
  kind: "fatura" | "recorrente";
  ref_id: string;
  description: string;
  due_date: string | null;
  amount: number;
  paid: boolean;
  entity: string;
}

/**
 * Junta contas do mês ainda não pagas, lançamentos futuros das contas bancárias
 * e a fatura aberta estimada de cada cartão (quando ainda não existe fatura fechada
 * para aquele vencimento).
 */
export function upcomingItems(
  monthBills: MonthBillLike[],
  entries: LedgerEntry[],
  accounts: LedgerAccount[],
  cards: CardSummary[],
  today: string,
  until: string,
  entity: string = "all",
): UpcomingItem[] {
  const bankIds = new Set(accounts.filter((a) => a.kind === "bank").map((a) => a.id));
  const out: UpcomingItem[] = [];
  const billDue = new Set<string>();
  for (const b of monthBills) {
    if (b.paid || !b.due_date || b.due_date < today || b.due_date > until) continue;
    if (entity !== "all" && b.entity !== entity) continue;
    out.push({ date: b.due_date, description: b.description, amount: -Math.abs(b.amount), kind: b.kind, refId: b.ref_id });
  }
  for (const c of cards) {
    if (c.closedUnpaid?.due_date) billDue.add(`${c.account.id}:${c.closedUnpaid.due_date}`);
    if (entity !== "all" && c.account.default_entity !== entity) continue;
    if (!c.nextDue || c.nextDue < today || c.nextDue > until || !c.monthBill) continue;
    if (billDue.has(`${c.account.id}:${c.nextDue}`)) continue;
    out.push({
      date: c.nextDue,
      description: `Fatura ${c.brand.name} (parcial)`,
      amount: -c.monthBill,
      kind: "fatura",
      refId: `open:${c.account.id}`,
    });
  }
  for (const e of entries) {
    if (e.superseded || !bankIds.has(e.account_id) || e.date <= today || e.date > until) continue;
    if (entity !== "all" && e.entity !== entity) continue;
    if (e.flow === "transfer" || e.flow === "investment") continue;
    // Débito agendado da fatura que já está na lista.
    if (e.flow === "card_payment" && out.some((o) => o.kind === "fatura" && cents(o.amount) === cents(e.amount))) continue;
    out.push({ date: e.date, description: entryDisplay(e).name, amount: e.amount, kind: "previsto", refId: e.id });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.amount - b.amount);
}
