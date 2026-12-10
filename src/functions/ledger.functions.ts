import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { LedgerSnapshot } from "@/core/ledger/types";

export const getLedger = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<LedgerSnapshot> => {
    const { supabase, userId } = context;

    const [accounts, entries, bills, rules] = await Promise.all([
      supabase.from("fin_accounts").select("*").eq("user_id", userId).order("kind").order("name"),
      supabase
        .from("fin_entries")
        .select(
          "id,account_id,bill_id,date,description,description_raw,amount,flow,category,entity,status,origin,reference_month,installment_number,total_installments,superseded,raw",
        )
        .eq("user_id", userId)
        .eq("superseded", false)
        .order("date", { ascending: false })
        .limit(5000),
      supabase.from("fin_bills").select("*").eq("user_id", userId).eq("superseded", false),
      supabase.from("fin_rules").select("*").eq("user_id", userId).order("priority"),
    ]);

    const err = accounts.error ?? entries.error ?? bills.error ?? rules.error;
    if (err) throw new Error(err.message);

    const lastSync =
      (accounts.data ?? [])
        .map((a) => a.last_synced_at)
        .filter(Boolean)
        .sort()
        .pop() ?? null;

    // Somente campos de exibição do payload bruto (nada de documentos, contas ou ids).
    const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
    const entryRows = (entries.data ?? []).map((e) => {
      const r = (e as { raw?: unknown }).raw;
      const o = (r && typeof r === "object" && !Array.isArray(r) ? r : {}) as Record<string, any>;
      return {
        ...e,
        raw: {
          operationType: str(o["operationType"]),
          paymentMethod: str(o["paymentMethod"]),
          receiverName: str(o["paymentData"]?.receiver?.name),
          payerName: str(o["paymentData"]?.payer?.name),
          businessName: str(o["merchant"]?.businessName),
          descriptionRaw: str(o["descriptionRaw"]),
        },
      };
    });

    return {
      accounts: (accounts.data ?? []) as never,
      entries: entryRows as never,
      bills: (bills.data ?? []) as never,
      rules: (rules.data ?? []) as never,
      lastSync,
    };
  });

export const updateEntry = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      id: string;
      patch: Partial<{
        category: string;
        entity: string;
        description: string;
        flow: string;
        status: string;
      }>;
      learn?: boolean;
    }) => input,
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { data: current, error: readErr } = await supabase
      .from("fin_entries")
      .select("id,account_id,description,description_raw,category,entity,manual_fields")
      .eq("id", data.id)
      .eq("user_id", userId)
      .single();
    if (readErr) throw new Error(readErr.message);

    // Campos editados à mão viram autoridade: a IA nunca mais sobrescreve.
    const manual = new Set<string>(((current.manual_fields as string[] | null) ?? []).map(String));
    for (const k of ["description", "category", "entity", "flow"] as const) {
      if (data.patch[k] !== undefined) manual.add(k);
    }

    const patch = {
      ...data.patch,
      status: data.patch.status ?? "classified",
      manual_fields: [...manual],
    };
    const { error } = await supabase
      .from("fin_entries")
      .update(patch as never)
      .eq("id", data.id)
      .eq("user_id", userId);
    if (error) throw new Error(error.message);

    // Aprende a edição como regra do estabelecimento naquele cartão/conta
    if (data.learn !== false && (data.patch.entity || data.patch.category || data.patch.description)) {
      const { merchantKey } = await import("./classify");
      const key = merchantKey(current.description_raw || current.description || "");
      if (key) {
        const { data: existing } = await supabase
          .from("fin_rules")
          .select("id")
          .eq("user_id", userId)
          .eq("match_key", key)
          .eq("account_id", current.account_id)
          .maybeSingle();
        const payload = {
          user_id: userId,
          match_key: key,
          account_id: current.account_id,
          priority: 50,
          entity: data.patch.entity ?? null,
          category: data.patch.category ?? null,
          clean_name: data.patch.description ?? null,
          sample: current.description_raw ?? current.description,
        };
        if (existing) {
          await supabase
            .from("fin_rules")
            .update({
              entity: payload.entity ?? undefined,
              category: payload.category ?? undefined,
              clean_name: payload.clean_name ?? undefined,
            } as never)
            .eq("id", existing.id);
        } else {
          await supabase.from("fin_rules").insert(payload as never);
        }
      }
    }
    return { ok: true };
  });

export const updateAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      id: string;
      patch: Partial<{ name: string; default_entity: string; closing_day: number; due_day: number; active: boolean }>;
    }) => input,
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { error } = await supabase
      .from("fin_accounts")
      .update(data.patch as never)
      .eq("id", data.id)
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const saveRule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      id?: string;
      match_key: string;
      account_id: string | null;
      entity: string | null;
      category: string | null;
      clean_name: string | null;
      active?: boolean;
    }) => input,
  )
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const row = {
      user_id: userId,
      match_key: data.match_key.trim().toLowerCase(),
      account_id: data.account_id,
      entity: data.entity,
      category: data.category,
      clean_name: data.clean_name,
      active: data.active ?? true,
      priority: 50,
    };
    const { error } = data.id
      ? await supabase.from("fin_rules").update(row as never).eq("id", data.id).eq("user_id", userId)
      : await supabase.from("fin_rules").insert(row as never);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteRule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => input)
  .handler(async ({ context, data }) => {
    const { supabase, userId } = context;
    const { error } = await supabase.from("fin_rules").delete().eq("id", data.id).eq("user_id", userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Reaplica todas as regras aos lançamentos ainda não revisados manualmente. */
export const applyRules = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { classifyEntry } = await import("./classify");

    const [{ data: accounts }, { data: rules }, { data: entries }] = await Promise.all([
      supabase.from("fin_accounts").select("*").eq("user_id", userId),
      supabase.from("fin_rules").select("*").eq("user_id", userId),
      supabase
        .from("fin_entries")
        .select("id,account_id,description,description_raw,category,entity,status")
        .eq("user_id", userId)
        .eq("superseded", false)
        .limit(5000),
    ]);

    let changed = 0;
    for (const e of entries ?? []) {
      const account = (accounts ?? []).find((a) => a.id === e.account_id);
      const c = classifyEntry(e as never, account as never, (rules ?? []) as never);
      if (!c.ruleId) continue;
      const patch: Record<string, unknown> = {};
      if (c.entity !== e.entity) patch.entity = c.entity;
      if (c.category !== e.category) patch.category = c.category;
      if (c.description && c.description !== e.description) patch.description = c.description;
      if (e.status !== "classified") patch.status = "classified";
      patch.rule_id = c.ruleId;
      if (Object.keys(patch).length > 1 || e.status !== "classified") {
        await supabase.from("fin_entries").update(patch as never).eq("id", e.id);
        changed++;
      }
    }
    return { changed };
  });
