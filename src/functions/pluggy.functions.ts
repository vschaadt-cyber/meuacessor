import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const API = "https://api.pluggy.ai";
const FROM_DATE = "2026-06-01";

// Conexões conhecidas (Nubank, Porto, Bradesco) — somadas às descobertas via GET /items.
const KNOWN_ITEM_IDS = [
  "8a772a76-cde7-49ae-9fb0-266b39cb513b",
  "78e694c7-4844-4e05-b861-0af864e1a554",
  "3848b78b-c15e-4d1c-ba21-54ac1e4c5937",
];

type Json = Record<string, any>;

async function pluggyAuth(): Promise<string> {
  const clientId = process.env.PLUGGY_CLIENT_ID;
  const clientSecret = process.env.PLUGGY_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error("Secrets da Pluggy não configurados");
  const res = await fetch(`${API}/auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ clientId, clientSecret }),
  });
  if (!res.ok) throw new Error(`Pluggy auth falhou: ${res.status} ${await res.text()}`);
  const json = (await res.json()) as { apiKey?: string };
  if (!json.apiKey) throw new Error("Pluggy auth sem apiKey");
  return json.apiKey;
}

async function pGet(apiKey: string, path: string): Promise<Json> {
  const res = await fetch(`${API}${path}`, { headers: { "X-API-KEY": apiKey, accept: "application/json" } });
  if (!res.ok) throw new Error(`Pluggy GET ${path} falhou: ${res.status} ${await res.text()}`);
  return (await res.json()) as Json;
}

// Datas da Pluggy vêm em UTC. Meia-noite UTC = data "pura"; senão converte para GMT-3.
function toLocalDate(iso?: string | null): string | null {
  if (!iso) return null;
  if (/T00:00:00(\.000)?Z$/.test(iso) || /^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso.slice(0, 10);
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso.slice(0, 10);
  return new Date(d.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);
}

async function listTransactions(apiKey: string, accountId: string): Promise<Json[]> {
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

async function listInvestments(apiKey: string, itemId: string): Promise<Json[]> {
  try {
    const r = await pGet(apiKey, `/investments?itemId=${itemId}`);
    return (r.results as Json[]) ?? [];
  } catch {
    return [];
  }
}

async function upsertChunks(supabase: any, table: string, rows: Json[]) {
  for (let i = 0; i < rows.length; i += 400) {
    const { error } = await supabase.from(table).upsert(rows.slice(i, i + 400), { onConflict: "id" });
    if (error) throw new Error(`${table}: ${error.message}`);
  }
}

export const syncPluggy = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const supabase = context.supabase as any;
    const userId = context.userId;

    const { data: run } = await supabase
      .from("pluggy_sync_runs")
      .insert({ user_id: userId })
      .select("id")
      .single();

    try {
      const apiKey = await pluggyAuth();

      // Descobre TODOS os itens da aplicação (não usa mais PLUGGY_ITEM_ID fixo).
      let itemIds: string[] = [];
      try {
        const itemsRes = await pGet(apiKey, `/items`);
        itemIds = ((itemsRes.results as Json[]) ?? [])
          .map((i) => i.id as string)
          .filter(Boolean);
      } catch {
        // ignora, cai no fallback abaixo
      }
      if (process.env.PLUGGY_ITEM_ID) itemIds.push(process.env.PLUGGY_ITEM_ID);
      itemIds.push(...KNOWN_ITEM_IDS);
      itemIds = [...new Set(itemIds)];
      if (itemIds.length === 0) throw new Error("Nenhum item conectado na Pluggy");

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
          itemErrors.push(`${itemId}: ${e instanceof Error ? e.message : String(e)}`);
          continue;
        }
        accCount += accounts.length;

        // Aplicações do item: dado bruto e classificação do provedor preservados.
        // A classificação normalizada é decidida na ingestão (ver ledger/sweep.ts).
        const investments = await listInvestments(apiKey, itemId);
        invCount += investments.length;
        if (investments.length) {
          await upsertChunks(
            supabase,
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


        await upsertChunks(
          supabase,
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
          await upsertChunks(
            supabase,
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
            await upsertChunks(
              supabase,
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
      const { ingestPluggy } = await import("@/core/ledger/ingest.server");
      const ledger = await ingestPluggy(supabase, userId);

      const counts = {
        items: itemIds.length,
        accounts: accCount,
        transactions: txCount,
        bills: billCount,
        investments: invCount,
        ledger,
        itemErrors,
      };
      if (run?.id) {
        await supabase
          .from("pluggy_sync_runs")
          .update({ finished_at: new Date().toISOString(), ok: true, counts })
          .eq("id", run.id);
      }
      return counts;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (run?.id) {
        await supabase
          .from("pluggy_sync_runs")
          .update({ finished_at: new Date().toISOString(), ok: false, error: msg.slice(0, 2000) })
          .eq("id", run.id);
      }
      throw new Error(msg);
    }
  });
