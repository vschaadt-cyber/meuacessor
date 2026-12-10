/**
 * Pluggy (Open Finance): baixa contas, transações, faturas e aplicações,
 * grava o espelho bruto em pluggy_* e depois normaliza para fin_* (ingest).
 */
import type { Sql } from "./db.server";
import { ingestPluggy } from "./ingest.server";

const API = "https://api.pluggy.ai";
const FROM_DATE = process.env.PLUGGY_FROM_DATE || "2026-06-01";

/** Conexões (items) da Pluggy configuradas em PLUGGY_ITEM_IDS, separadas por vírgula. */
function configuredItemIds(): string[] {
  return (process.env.PLUGGY_ITEM_IDS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

type Json = Record<string, any>;

async function pluggyAuth(): Promise<string> {
  const clientId = process.env.PLUGGY_CLIENT_ID;
  const clientSecret = process.env.PLUGGY_CLIENT_SECRET;
  if (!clientId || !clientSecret)
    throw new Error("Secrets da Pluggy não configurados");
  const res = await fetch(`${API}/auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ clientId, clientSecret }),
  });
  if (!res.ok)
    throw new Error(`Pluggy auth falhou: ${res.status} ${await res.text()}`);
  const json = (await res.json()) as { apiKey?: string };
  if (!json.apiKey) throw new Error("Pluggy auth sem apiKey");
  return json.apiKey;
}

async function pGet(apiKey: string, path: string): Promise<Json> {
  const res = await fetch(`${API}${path}`, {
    headers: { "X-API-KEY": apiKey, accept: "application/json" },
  });
  if (!res.ok)
    throw new Error(
      `Pluggy GET ${path} falhou: ${res.status} ${await res.text()}`,
    );
  return (await res.json()) as Json;
}

// Datas da Pluggy vêm em UTC. Meia-noite UTC = data "pura"; senão converte para GMT-3.
function toLocalDate(iso?: string | null): string | null {
  if (!iso) return null;
  if (/T00:00:00(\.000)?Z$/.test(iso) || /^\d{4}-\d{2}-\d{2}$/.test(iso))
    return iso.slice(0, 10);
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso.slice(0, 10);
  return new Date(d.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);
}

async function listTransactions(
  apiKey: string,
  accountId: string,
): Promise<Json[]> {
  const out: Json[] = [];
  let path = `/v2/transactions?accountId=${accountId}&dateFrom=${FROM_DATE}`;
  let guard = 0;
  while (path && guard++ < 200) {
    const page = await pGet(apiKey, path);
    const results = (page.results as Json[]) ?? [];
    out.push(...results);
    const next = (page.next as string) || null;
    if (!next || !results.length) break;
    path = `/v2/transactions${next.startsWith("?") ? next : `?${next}`}`;
  }
  return out;
}

async function listBills(apiKey: string, accountId: string): Promise<Json[]> {
  try {
    const r = await pGet(apiKey, `/bills?accountId=${accountId}`);
    return (r.results as Json[]) ?? [];
  } catch {
    return [];
  }
}

async function listInvestments(
  apiKey: string,
  itemId: string,
): Promise<Json[]> {
  try {
    const r = await pGet(apiKey, `/investments?itemId=${itemId}`);
    return (r.results as Json[]) ?? [];
  } catch {
    return [];
  }
}

/** Grava (insere ou atualiza pelo id) em lotes. `raw` vai como JSON. */
async function upsertById(sql: Sql, table: string, rows: Json[]) {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]);
  const updates = cols
    .filter((c) => c !== "id")
    .map((c) => `${c} = EXCLUDED.${c}`)
    .join(", ");
  for (let i = 0; i < rows.length; i += 400) {
    const chunk: any[] = rows
      .slice(i, i + 400)
      .map((r) => ({ ...r, raw: r.raw == null ? null : sql.json(r.raw) }));
    const q = sql as any;
    await q`INSERT INTO ${q(table)} ${q(chunk, cols)} ON CONFLICT (id) DO UPDATE SET ${q.unsafe(updates)}`;
  }
}

export async function runPluggySync(sql: Sql, userId: string) {
  const [run] =
    await sql`INSERT INTO pluggy_sync_runs (user_id) VALUES (${userId}) RETURNING id`;

  try {
    const apiKey = await pluggyAuth();

    // Itens configurados + os que a API listar.
    let itemIds: string[] = configuredItemIds();
    try {
      const itemsRes = await pGet(apiKey, `/items`);
      itemIds.push(
        ...((itemsRes.results as Json[]) ?? [])
          .map((i) => i.id as string)
          .filter(Boolean),
      );
    } catch {
      // a listagem nem sempre está disponível; seguimos com os configurados
    }
    itemIds = [...new Set(itemIds)];
    if (itemIds.length === 0)
      throw new Error(
        "Nenhuma conexão da Pluggy configurada (PLUGGY_ITEM_IDS).",
      );

    const now = new Date().toISOString();
    let accCount = 0;
    let txCount = 0;
    let billCount = 0;
    let invCount = 0;

    const itemErrors: string[] = [];
    for (const itemId of itemIds) {
      let accounts: Json[] = [];
      try {
        const accRes = await pGet(apiKey, `/accounts?itemId=${itemId}`);
        accounts = (accRes.results as Json[]) ?? [];
      } catch (e) {
        itemErrors.push(
          `${itemId}: ${e instanceof Error ? e.message : String(e)}`,
        );
        continue;
      }
      accCount += accounts.length;

      // Aplicações do item: dado bruto e classificação do provedor preservados.
      // A classificação normalizada é decidida na ingestão (ver ledger/sweep.ts).
      const investments = await listInvestments(apiKey, itemId);
      invCount += investments.length;
      if (investments.length) {
        await upsertById(
          sql,
          "pluggy_investments",
          investments.map((i) => ({
            id: i.id,
            user_id: userId,
            item_id: itemId,
            provider_type: i.type ?? null,
            provider_subtype: i.subtype ?? null,
            name: i.name ?? null,
            balance: i.balance ?? i.value ?? null,
            raw: i,
            synced_at: now,
          })),
        );
      }

      await upsertById(
        sql,
        "pluggy_accounts",
        accounts.map((a) => ({
          id: a.id,
          user_id: userId,
          item_id: itemId,
          type: a.type ?? null,
          subtype: a.subtype ?? null,
          name: a.marketingName ?? a.name ?? null,
          number: a.number ?? null,
          balance: a.balance ?? null,
          credit_limit: a.creditData?.creditLimit ?? null,
          raw: a,
          synced_at: now,
        })),
      );

      for (const a of accounts) {
        const txs = await listTransactions(apiKey, a.id);
        txCount += txs.length;
        await upsertById(
          sql,
          "pluggy_transactions",
          txs.map((t) => ({
            id: t.id,
            user_id: userId,
            account_id: a.id,
            date: toLocalDate(t.date) ?? FROM_DATE,
            description: t.description ?? t.descriptionRaw ?? null,
            amount: t.amount,
            type: t.type ?? null,
            status: t.status ?? null,
            category: t.category ?? null,
            operation_type: t.operationType ?? null,
            bill_id: t.creditCardMetadata?.billId ?? null,
            bill_forecast: t.creditCardMetadata?.billForecastDate ?? null,
            installment_number: t.creditCardMetadata?.installmentNumber ?? null,
            total_installments: t.creditCardMetadata?.totalInstallments ?? null,
            purchase_date: toLocalDate(t.creditCardMetadata?.purchaseDate),
            raw: t,
            synced_at: now,
          })),
        );

        if (a.type === "CREDIT") {
          const bills = await listBills(apiKey, a.id);
          billCount += bills.length;
          await upsertById(
            sql,
            "pluggy_bills",
            bills.map((b) => ({
              id: b.id,
              user_id: userId,
              account_id: a.id,
              due_date: toLocalDate(b.dueDate),
              closing_date: toLocalDate(b.billClosingDate),
              total_amount: b.totalAmount ?? null,
              raw: b,
              synced_at: now,
            })),
          );
        }
      }
    }

    // Leva os dados brutos para a camada usada pelas telas (contas, extrato, cartões).
    const ledger = await ingestPluggy(sql, userId);

    const counts = {
      items: itemIds.length,
      accounts: accCount,
      transactions: txCount,
      bills: billCount,
      investments: invCount,
      ledger,
      itemErrors,
    };
    await sql`UPDATE pluggy_sync_runs SET finished_at = now(), ok = true, counts = ${sql.json(counts as never)} WHERE id = ${run.id}`;
    return counts;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await sql`UPDATE pluggy_sync_runs SET finished_at = now(), ok = false, error = ${msg.slice(0, 2000)} WHERE id = ${run.id}`;
    throw new Error(msg);
  }
}
