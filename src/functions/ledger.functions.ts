import { createServerFn } from "@tanstack/react-start";
import { requireAuth } from "@/server/middleware";
import type { LedgerSnapshot } from "@/core/ledger/types";

export const getLedger = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<LedgerSnapshot> => {
    const { sql, userId } = context;

    const [accounts, entries, bills, rules] = await Promise.all([
      sql`SELECT * FROM fin_accounts WHERE user_id = ${userId} ORDER BY kind, name`,
      sql`
        SELECT e.id, e.account_id, e.bill_id, e.date, e.description, e.description_raw, e.amount, e.flow,
               e.category, e.entity, e.status, e.origin, e.reference_month, e.installment_number,
               e.total_installments, e.superseded, e.raw, left(p.bill_forecast, 7) AS bill_forecast
        FROM fin_entries e
        LEFT JOIN pluggy_transactions p
          ON e.origin = 'pluggy' AND p.id = e.external_id AND p.user_id = e.user_id
        WHERE e.user_id = ${userId} AND e.superseded = false
        ORDER BY e.date DESC
        LIMIT 5000`,
      sql`SELECT * FROM fin_bills WHERE user_id = ${userId} AND superseded = false`,
      sql`SELECT * FROM fin_rules WHERE user_id = ${userId} ORDER BY priority`,
    ]);

    const lastSync =
      accounts
        .map((a) => a.last_synced_at as string | null)
        .filter(Boolean)
        .sort()
        .pop() ?? null;

    // Somente campos de exibição do payload bruto (nada de documentos, contas ou ids).
    const str = (v: unknown) =>
      typeof v === "string" && v.trim() ? v.trim() : null;
    const entryRows = entries.map((e) => {
      const r = e.raw as unknown;
      const o = (
        r && typeof r === "object" && !Array.isArray(r) ? r : {}
      ) as Record<string, any>;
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
      accounts: [...accounts] as never,
      entries: entryRows as never,
      bills: [...bills] as never,
      rules: [...rules] as never,
      lastSync,
    };
  });

export const updateEntry = createServerFn({ method: "POST" })
  .middleware([requireAuth])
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
    const { sql, userId } = context;
    const { defined } = await import("@/server/db.server");
    const [current] = await sql`
      SELECT id, account_id, description, description_raw, category, entity, manual_fields
      FROM fin_entries WHERE id = ${data.id} AND user_id = ${userId}`;
    if (!current) throw new Error("Lançamento não encontrado");

    // Campos editados à mão viram autoridade: a classificação automática nunca mais sobrescreve.
    const manual = new Set<string>(
      ((current.manual_fields as string[] | null) ?? []).map(String),
    );
    for (const k of ["description", "category", "entity", "flow"] as const) {
      if (data.patch[k] !== undefined) manual.add(k);
    }

    const p = data.patch;
    const patch = defined({
      category: p.category,
      entity: p.entity,
      description: p.description,
      flow: p.flow,
      status: p.status ?? "classified",
      manual_fields: [...manual],
    });
    await sql`UPDATE fin_entries SET ${sql(patch)} WHERE id = ${data.id} AND user_id = ${userId}`;

    // Aprende a edição como regra do estabelecimento naquele cartão/conta.
    if (data.learn !== false && (p.entity || p.category || p.description)) {
      const { merchantKey } = await import("@/core/ledger/classify");
      const key = merchantKey(
        current.description_raw || current.description || "",
      );
      if (key) {
        const [existing] = await sql`
          SELECT id FROM fin_rules
          WHERE user_id = ${userId} AND match_key = ${key} AND account_id = ${current.account_id}`;
        if (existing) {
          const rulePatch = defined({
            entity: p.entity,
            category: p.category,
            clean_name: p.description,
          });
          if (Object.keys(rulePatch).length) {
            await sql`UPDATE fin_rules SET ${sql(rulePatch)} WHERE id = ${existing.id}`;
          }
        } else {
          await sql`
            INSERT INTO fin_rules (user_id, match_key, account_id, priority, entity, category, clean_name, sample)
            VALUES (${userId}, ${key}, ${current.account_id}, 50, ${p.entity ?? null}, ${p.category ?? null},
                    ${p.description ?? null}, ${current.description_raw ?? current.description})`;
        }
      }
    }
    return { ok: true };
  });

export const updateAccount = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator(
    (input: {
      id: string;
      patch: Partial<{
        name: string;
        default_entity: string;
        closing_day: number;
        due_day: number;
        active: boolean;
      }>;
    }) => input,
  )
  .handler(async ({ context, data }) => {
    const { sql, userId } = context;
    const { defined } = await import("@/server/db.server");
    const p = data.patch;
    const patch = defined({
      name: p.name,
      default_entity: p.default_entity,
      closing_day: p.closing_day,
      due_day: p.due_day,
      active: p.active,
    });
    if (Object.keys(patch).length) {
      await sql`UPDATE fin_accounts SET ${sql(patch)} WHERE id = ${data.id} AND user_id = ${userId}`;
    }
    return { ok: true };
  });

export const saveRule = createServerFn({ method: "POST" })
  .middleware([requireAuth])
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
    const { sql, userId } = context;
    const row = {
      match_key: data.match_key.trim().toLowerCase(),
      account_id: data.account_id,
      entity: data.entity,
      category: data.category,
      clean_name: data.clean_name,
      active: data.active ?? true,
      priority: 50,
    };
    if (data.id) {
      await sql`UPDATE fin_rules SET ${sql(row)} WHERE id = ${data.id} AND user_id = ${userId}`;
    } else {
      await sql`INSERT INTO fin_rules ${sql({ ...row, user_id: userId })}`;
    }
    return { ok: true };
  });

export const deleteRule = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((input: { id: string }) => input)
  .handler(async ({ context, data }) => {
    const { sql, userId } = context;
    await sql`DELETE FROM fin_rules WHERE id = ${data.id} AND user_id = ${userId}`;
    return { ok: true };
  });

/** Reaplica todas as regras aos lançamentos ainda não revisados manualmente. */
export const applyRules = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    const { sql, userId } = context;
    const { classifyEntry } = await import("@/core/ledger/classify");

    const [accounts, rules, entries] = await Promise.all([
      sql`SELECT * FROM fin_accounts WHERE user_id = ${userId}`,
      sql`SELECT * FROM fin_rules WHERE user_id = ${userId}`,
      sql`
        SELECT id, account_id, description, description_raw, category, entity, status
        FROM fin_entries WHERE user_id = ${userId} AND superseded = false
        LIMIT 5000`,
    ]);

    let changed = 0;
    for (const e of entries) {
      const account = accounts.find((a) => a.id === e.account_id);
      const c = classifyEntry(
        e as never,
        account as never,
        [...rules] as never,
      );
      if (!c.ruleId) continue;
      const patch: Record<string, unknown> = {};
      if (c.entity !== e.entity) patch.entity = c.entity;
      if (c.category !== e.category) patch.category = c.category;
      if (c.description && c.description !== e.description)
        patch.description = c.description;
      if (e.status !== "classified") patch.status = "classified";
      patch.rule_id = c.ruleId;
      if (Object.keys(patch).length > 1 || e.status !== "classified") {
        await sql`UPDATE fin_entries SET ${sql(patch)} WHERE id = ${e.id} AND user_id = ${userId}`;
        changed++;
      }
    }
    return { changed };
  });
