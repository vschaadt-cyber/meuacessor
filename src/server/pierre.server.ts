/**
 * Pierre Finance (Open Finance): baixa contas, transações e faturas,
 * grava o espelho bruto nas tabelas pluggy_* (o formato dos dados é o mesmo
 * do agregador por trás da Pierre) e depois normaliza para fin_* (ingest).
 *
 * Docs: https://docs.pierre.finance/api-reference/introduction
 */
import type { Sql } from "./db.server";
import { ingestPluggy } from "./ingest.server";

const API = "https://www.pierre.finance/tools/api";
const REQUEST_TIMEOUT_MS = 60_000;
/** Execução sem `finished_at` mais velha que isto é considerada morta (processo caiu). */
export const SYNC_STALE_MINUTES = 20;

export class SyncBusyError extends Error {
  constructor() {
    super("Já há uma sincronização em andamento. Aguarde alguns minutos.");
    this.name = "SyncBusyError";
  }
}

type Json = Record<string, any>;

function apiKey(): string {
  const key = process.env.PIERRE_API_KEY;
  if (!key) throw new Error("Chave da Pierre não configurada (PIERRE_API_KEY).");
  return key;
}

async function pGet(path: string): Promise<Json> {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${apiKey()}` }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Pierre ${path.split("?")[0]} falhou: ${res.status} ${(await res.text()).slice(0, 200)}`);
  const json = (await res.json()) as Json;
  if (json.success === false) throw new Error(`Pierre ${path.split("?")[0]}: ${json.error ?? json.message ?? "erro"}`);
  return json;
}

/** Pede aos bancos dados novos. É lento e opcional: erros não derrubam a sincronização. */
async function requestBankRefresh(): Promise<string | null> {
  try {
    const res = await fetch(`${API}/manual-update`, { method: "POST", headers: { Authorization: `Bearer ${apiKey()}` }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    const json = (await res.json().catch(() => ({}))) as Json;
    return res.ok ? null : String(json.message ?? json.error ?? res.status);
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

// Datas vêm em UTC. Meia-noite UTC = data "pura"; senão converte para GMT-3.
export function toLocalDate(iso?: string | null): string | null {
  if (!iso) return null;
  if (/T00:00:00(\.0+)?Z$/.test(iso) || /^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso.slice(0, 10);
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso.slice(0, 10);
  return new Date(d.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);
}

const num = (v: unknown): number | null => (v == null || v === "" ? null : Number(v));

/** Janelas mensais [início, fim] de `from` até hoje. */
export function monthWindows(from: string, today = new Date()): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  let d = new Date(`${from.slice(0, 7)}-01T00:00:00Z`);
  const end = today.toISOString().slice(0, 10);
  while (d.toISOString().slice(0, 10) <= end) {
    const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
    const last = new Date(next.getTime() - 86400_000).toISOString().slice(0, 10);
    const start = d.toISOString().slice(0, 10) < from ? from : d.toISOString().slice(0, 10);
    out.push([start, last < end ? last : end]);
    d = next;
  }
  return out;
}

async function listTransactions(from: string): Promise<Json[]> {
  const all = new Map<string, Json>();
  for (const [start, end] of monthWindows(from)) {
    const r = await pGet(`/get-transactions?startDate=${start}&endDate=${end}&format=raw`);
    for (const t of (r.data as Json[]) ?? []) all.set(String(t.id), t);
  }
  return [...all.values()];
}

/** Grava (insere ou atualiza pelo id) em lotes. `raw` vai como JSON. */
async function upsertById(sql: Sql, table: string, rows: Json[]) {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]);
  const updates = cols
    .filter((c) => c !== "id")
    .map((c) => `${c} = EXCLUDED.${c}`)
    .join(", ");
  const q = sql as any;
  for (let i = 0; i < rows.length; i += 400) {
    const chunk = rows.slice(i, i + 400).map((r) => ({ ...r, raw: r.raw == null ? null : sql.json(r.raw) }));
    await q`INSERT INTO ${q(table)} ${q(chunk, cols)} ON CONFLICT (id) DO UPDATE SET ${q.unsafe(updates)}`;
  }
}

/**
 * Abre a execução em pluggy_sync_runs, recusando se já houver outra em andamento
 * (manual x agendada, inclusive entre processos: a trava de transação serializa).
 */
async function startSyncRun(sql: Sql, userId: string): Promise<string> {
  const id = await sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext(${"bank-sync:" + userId}))`;
    const [busy] = await tx`
      SELECT 1 FROM pluggy_sync_runs
      WHERE user_id = ${userId} AND finished_at IS NULL
        AND started_at > now() - make_interval(mins => ${SYNC_STALE_MINUTES})
      LIMIT 1`;
    if (busy) return null;
    const [run] = await tx`INSERT INTO pluggy_sync_runs (user_id) VALUES (${userId}) RETURNING id`;
    return run.id as string;
  });
  if (id === null) throw new SyncBusyError();
  return id;
}

export async function runBankSync(sql: Sql, userId: string, opts: { refresh?: boolean } = {}) {
  const runId = await startSyncRun(sql, userId);
  try {
    const from = process.env.BANK_FROM_DATE || "2026-06-01";
    const refreshError = opts.refresh ? await requestBankRefresh() : null;

    const [accRes, billRes, txs] = await Promise.all([pGet("/get-accounts"), pGet("/get-bills"), listTransactions(from)]);
    const accounts = ((accRes.data as Json[]) ?? []).filter((a) => a.connectorName); // ignora a "Carteira" interna da Pierre
    const bills = (billRes.data as Json[]) ?? [];
    const now = new Date().toISOString();

    // Dados que a conta não traz, mas vêm junto das transações/faturas.
    const itemByAccount = new Map<string, string>();
    const creditByAccount = new Map<string, Json>();
    for (const t of txs) {
      if (t.account_item_id) itemByAccount.set(t.account_id, t.account_item_id);
      if (t.account_credit_data) creditByAccount.set(t.account_id, t.account_credit_data);
    }
    for (const b of bills) if (b.itemId) itemByAccount.set(b.accountId, b.itemId);

    const known = new Set(accounts.map((a) => String(a.id)));

    await upsertById(
      sql,
      "pluggy_accounts",
      accounts.map((a) => {
        const credit = creditByAccount.get(a.id) ?? null;
        const label = a.customName || (a.type === "CREDIT" ? `${a.connectorName} ${a.name}` : a.connectorName || a.name);
        return {
          id: a.id,
          user_id: userId,
          item_id: itemByAccount.get(a.id) ?? "pierre",
          type: a.type ?? null,
          subtype: a.subtype ?? null,
          name: label,
          number: null,
          balance: num(a.balance),
          credit_limit: num(credit?.creditLimit),
          raw: {
            ...a,
            marketingName: a.connectorName ?? a.marketingName ?? null,
            creditData: credit ? { creditLimit: credit.creditLimit, availableCreditLimit: credit.availableCreditLimit } : null,
          },
          synced_at: now,
        };
      }),
    );

    const txRows = txs
      .filter((t) => known.has(String(t.account_id)))
      .map((t) => {
        const cc = (t.credit_card_data ?? null) as Json | null;
        return {
          id: t.id,
          user_id: userId,
          account_id: t.account_id,
          date: toLocalDate(t.date) ?? from,
          purchase_date: toLocalDate(cc?.purchaseDate),
          description: t.description ?? t.original_description ?? null,
          amount: Number(t.amount),
          type: t.type ?? null,
          status: t.status ?? null,
          category: t.category ?? t.original_category ?? null,
          operation_type: t.operation_type ?? t.operationType ?? null,
          bill_id: cc?.billId ?? null,
          bill_forecast: cc?.billForecastDate ?? null,
          installment_number: cc?.installmentNumber ?? null,
          total_installments: cc?.totalInstallments ?? null,
          // Mesmo desenho de campos que as regras de normalização já entendem.
          raw: {
            ...t,
            category: t.category ?? t.original_category ?? null,
            descriptionRaw: t.original_description ?? null,
            operationType: t.operation_type ?? t.operationType ?? null,
            paymentData: t.payment_data ?? null,
            creditCardMetadata: cc,
          },
          synced_at: now,
        };
      });
    await upsertById(sql, "pluggy_transactions", txRows);

    // A Pierre não lista os pagamentos dentro da fatura: usamos os pagamentos que
    // aparecem como lançamento negativo no próprio cartão como evidência
    // (a conciliação só aceita valor idêntico ao total e no mês do vencimento).
    const paymentsByAccount = new Map<string, Json[]>();
    for (const t of txRows) {
      const op = String(t.operation_type ?? "").toUpperCase();
      const cat = String(t.category ?? "").toLowerCase();
      if (t.amount >= 0 || !(op === "PAGAMENTO_FATURA" || cat === "pagamento de cartão de crédito")) continue;
      const list = paymentsByAccount.get(t.account_id) ?? [];
      list.push({ id: t.id, amount: Math.abs(t.amount), valueType: "FULL_PAYMENT", paymentDate: t.date });
      paymentsByAccount.set(t.account_id, list);
    }

    await upsertById(
      sql,
      "pluggy_bills",
      bills
        .filter((b) => known.has(String(b.accountId)))
        .map((b) => ({
          id: b.id,
          user_id: userId,
          account_id: b.accountId,
          due_date: toLocalDate(b.dueDate),
          closing_date: toLocalDate(b.billClosingDate),
          total_amount: num(b.totalAmount),
          raw: { ...b, payments: b.payments ?? paymentsByAccount.get(b.accountId) ?? [] },
          synced_at: now,
        })),
    );

    const ledger = await ingestPluggy(sql, userId);
    const counts = {
      source: "pierre",
      accounts: accounts.length,
      transactions: txRows.length,
      bills: bills.length,
      refreshError,
      ledger,
    };
    await sql`UPDATE pluggy_sync_runs SET finished_at = now(), ok = true, counts = ${sql.json(counts as never)} WHERE id = ${runId}`;
    return counts;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await sql`UPDATE pluggy_sync_runs SET finished_at = now(), ok = false, error = ${msg.slice(0, 2000)} WHERE id = ${runId}`;
    throw new Error(msg);
  }
}
