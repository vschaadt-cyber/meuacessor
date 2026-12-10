/**
 * Ingestão: pluggy_* (espelho bruto da API) -> fin_* (camada usada pelo app).
 * Nunca sobrescreve campos editados manualmente (manual_fields).
 */
import { merchantKey, classifyEntry } from "@/core/ledger/classify";
import { reconcileBillPayments } from "@/core/ledger/bill-reconcile";
import { reconcileSweepCash, type SweepInvestment } from "@/core/ledger/sweep";
import { normalizeFlowAndCategory } from "@/core/ledger/normalize";

type Any = Record<string, any>;

function refMonth(d: string): string {
  return d.slice(0, 7);
}


export async function ingestPluggy(supabase: Any, userId: string) {
  const [{ data: pAccounts }, { data: pTx }, { data: pBills }, invRes] = await Promise.all([
    supabase.from("pluggy_accounts").select("*").eq("user_id", userId),
    supabase.from("pluggy_transactions").select("*").eq("user_id", userId).limit(20000),
    supabase.from("pluggy_bills").select("*").eq("user_id", userId),
    supabase.from("pluggy_investments").select("*").eq("user_id", userId),
  ]);
  if (invRes.error) throw new Error(`pluggy_investments (leitura): ${invRes.error.message}`);
  const pInvestments: Any[] = invRes.data ?? [];

  const accounts: Any[] = pAccounts ?? [];
  if (accounts.length === 0) return { accounts: 0, entries: 0, bills: 0 };

  // ---- contas ----
  const { data: existingAccounts } = await supabase.from("fin_accounts").select("*").eq("user_id", userId);
  const byExternal = new Map<string, Any>((existingAccounts ?? []).map((a: Any) => [a.external_id, a]));
  const now = new Date().toISOString();

  // Aplicação automática (varredura) que comprovadamente é saldo disponível da conta.
  const sweepInvestments: SweepInvestment[] = pInvestments.map((i) => ({
    id: String(i.id),
    itemId: String(i.item_id),
    name: i.name ?? null,
    type: i.provider_type ?? null,
    subtype: i.provider_subtype ?? null,
    balance: i.balance == null ? null : Number(i.balance),
  }));
  const sweptByAccount = new Map<string, ReturnType<typeof reconcileSweepCash>>();
  const sweptInvestmentIds = new Set<string>();
  for (const a of accounts) {
    const txs = (pTx ?? [])
      .filter((t: Any) => t.account_id === a.id)
      .map((t: Any) => ({
        id: String(t.id),
        date: t.date,
        description: t.description ?? null,
        amount: Number(t.amount),
        operationType: t.operation_type ?? null,
      }));
    const match = reconcileSweepCash(
      { id: String(a.id), itemId: String(a.item_id), type: a.type ?? null, subtype: a.subtype ?? null },
      txs,
      sweepInvestments,
    );
    if (match) {
      sweptByAccount.set(a.id, match);
      sweptInvestmentIds.add(match.investmentId);
    }
  }

  // Classificação normalizada das aplicações (o dado do provedor fica intacto).
  for (const i of pInvestments) {
    const kind = sweptInvestmentIds.has(String(i.id)) ? "cash_sweep" : "investment";
    const match = [...sweptByAccount.values()].find((m) => m && m.investmentId === String(i.id));
    if (i.normalized_kind === kind && !match) continue;
    const { error } = await supabase
      .from("pluggy_investments")
      .update({ normalized_kind: kind, normalized_reason: match ? match.evidence : null })
      .eq("id", i.id)
      .eq("user_id", userId);
    if (error) throw new Error(`pluggy_investments (gravação): ${error.message}`);
  }

  for (const a of accounts) {
    const kind = a.type === "CREDIT" ? "card" : "bank";
    const raw = (a.raw ?? {}) as Any;
    const swept = sweptByAccount.get(a.id) ?? null;
    const base = {
      user_id: userId,
      kind,
      name: a.name ?? "Conta",
      institution: raw.marketingName ?? raw.name ?? null,
      number: a.number ?? null,
      balance: a.balance ?? null,
      available_balance: raw.bankData?.automaticallyInvestedBalance ?? null,
      // Saldo do provedor fica intacto em `balance`; a varredura vai em campo separado.
      swept_cash: swept ? swept.amount : null,
      swept_cash_meta: swept ? { investment_id: swept.investmentId, ...swept.evidence } : null,
      credit_limit: a.credit_limit ?? null,
      available_limit: raw.creditData?.availableCreditLimit ?? null,
      origin: "pluggy",
      external_id: a.id,
      item_id: a.item_id,
      last_synced_at: now,
      updated_at: now,
    };
    const found = byExternal.get(a.id);
    if (found) {
      // preserva o nome que o usuário deu à conta
      const { name: _ignored, ...rest } = base;
      await supabase.from("fin_accounts").update(rest).eq("id", found.id);
      byExternal.set(a.id, { ...found, ...base });
    } else {
      const { data: inserted } = await supabase.from("fin_accounts").insert(base).select("*").single();
      if (inserted) byExternal.set(a.id, inserted);
    }
  }

  const accById = new Map<string, Any>([...byExternal.values()].map((a) => [a.external_id, a]));
  const pAccById = new Map<string, Any>(accounts.map((a) => [a.id, a]));

  // ---- faturas ----
  // Estado já gravado (nunca é revertido por falta de evidência nova).
  const { data: existingBills, error: billReadErr } = await supabase
    .from("fin_bills")
    .select("id,account_id,reference_month,origin,paid,paid_at,external_id")
    .eq("user_id", userId)
    .eq("origin", "pluggy");
  if (billReadErr) throw new Error(`fin_bills (leitura): ${billReadErr.message}`);
  const prevByExternal = new Map<string, Any>((existingBills ?? []).map((b: Any) => [b.external_id, b]));

  // Conciliação conservadora: usa TODOS os pluggy_bills do mesmo usuário/conta.
  const reconciled = reconcileBillPayments(
    (pBills ?? [])
      .filter((b: Any) => accById.get(b.account_id))
      .map((b: Any) => {
        const prev = prevByExternal.get(b.id);
        return {
          id: String(b.id),
          accountId: String(b.account_id),
          dueDate: b.due_date ?? null,
          total: Number(b.total_amount ?? 0),
          paid: Boolean(prev?.paid),
          paidAt: prev?.paid_at ?? null,
          payments: ((b.raw ?? {}) as Any).payments ?? null,
        };
      }),
  );

  let billCount = 0;
  let billsPaid = 0;
  const billIdByExternal = new Map<string, string>();
  for (const b of pBills ?? []) {
    const acc = accById.get(b.account_id);
    if (!acc) continue;
    const month = refMonth(b.due_date ?? b.closing_date ?? now.slice(0, 10));
    const state = reconciled.get(String(b.id));
    const row: Any = {
      user_id: userId,
      account_id: acc.id,
      reference_month: month,
      closing_date: b.closing_date,
      due_date: b.due_date,
      total: b.total_amount ?? 0,
      origin: "pluggy",
      external_id: b.id,
      updated_at: now,
    };
    // Só grava baixa com evidência nova; sem evidência preserva o estado anterior.
    if (state?.confirmed) {
      row.paid = true;
      row.paid_at = state.paidAt;
      billsPaid++;
    }
    const { data: saved, error: billErr } = await supabase
      .from("fin_bills")
      .upsert(row, { onConflict: "user_id,account_id,reference_month,origin" })
      .select("id")
      .single();
    if (billErr) throw new Error(`fin_bills (gravação): ${billErr.message}`);
    if (saved) billIdByExternal.set(b.id, saved.id);
    billCount++;
  }

  // ---- lançamentos ----
  const [{ data: rules }, { data: existingEntries }] = await Promise.all([
    supabase.from("fin_rules").select("*").eq("user_id", userId),
    supabase
      .from("fin_entries")
      .select("id,external_id,manual_fields,entity,category,description")
      .eq("user_id", userId)
      .eq("origin", "pluggy")
      .limit(20000),
  ]);
  const existingByExt = new Map<string, Any>((existingEntries ?? []).map((e: Any) => [e.external_id, e]));

  const inserts: Any[] = [];
  for (const t of pTx ?? []) {
    const pAcc = pAccById.get(t.account_id);
    const acc = accById.get(t.account_id);
    if (!acc || !pAcc) continue;
    const kind = pAcc.type === "CREDIT" ? "card" : "bank";
    const text = t.description ?? "";
    const rawPayload = { ...((t.raw ?? {}) as Any), category: t.category ?? (t.raw as Any)?.category ?? null };
    const norm = normalizeFlowAndCategory(kind, Number(t.amount), text, rawPayload, acc.name ?? pAcc.name);
    const { flow, amount } = norm;
    const month = kind === "card" && t.bill_id && billIdByExternal.has(t.bill_id)
      ? refMonth((pBills ?? []).find((b: Any) => b.id === t.bill_id)?.due_date ?? t.date)
      : refMonth(t.date);

    const prev = existingByExt.get(t.id);
    if (prev) {
      // já existe: só atualiza valores vindos do banco, preserva edições
      await supabase
        .from("fin_entries")
        .update({ amount, date: t.date, description_raw: text, reference_month: month, updated_at: now })
        .eq("id", prev.id);
      continue;
    }

    const draft = {
      account_id: acc.id,
      description: text,
      description_raw: text,
      // categoria vinda da normalização; a regra do usuário tem prioridade e sobrescreve
      category: norm.category ?? "outros",
      entity: acc.default_entity,
      status: norm.status,
    };
    const c = classifyEntry(draft as never, acc as never, (rules ?? []) as never);

    inserts.push({
      user_id: userId,
      account_id: acc.id,
      bill_id: t.bill_id ? billIdByExternal.get(t.bill_id) ?? null : null,
      date: t.date,
      description: c.description ?? text,
      description_raw: text,
      amount,
      flow,
      category: c.category,
      entity: c.entity,
      status: flow === "expense" || flow === "income" ? c.status : "classified",
      origin: "pluggy",
      external_id: t.id,
      reference_month: month,
      installment_number: t.installment_number,
      total_installments: t.total_installments,
      rule_id: c.ruleId ?? null,
      raw: t.raw,
    });
  }

  const newIds: string[] = [];
  for (let i = 0; i < inserts.length; i += 300) {
    const { data: saved, error } = await supabase
      .from("fin_entries")
      .insert(inserts.slice(i, i + 300))
      .select("id,status,category");
    if (error) throw new Error(`fin_entries: ${error.message}`);
    for (const row of saved ?? []) {
      if (row.status === "review" || row.category === "outros") newIds.push(row.id);
    }
  }

  // Classificação automática apenas dos lançamentos NOVOS desta sincronização.
  let classified = { done: 0, failed: 0, skipped: 0 };
  if (newIds.length > 0) {
    const { classifyMany } = await import("@/server/ai-classify.server");
    try {
      classified = await classifyMany(supabase, userId, newIds, 60);
    } catch {
      /* classificação é best-effort: nunca derruba a sincronização */
    }
  }

  // ignora chave não usada, mantém import estável
  void merchantKey;

  return { accounts: accounts.length, entries: inserts.length, bills: billCount, billsPaid, classified };
}
