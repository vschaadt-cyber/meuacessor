/** Lista e classifica em grupo os gastos sem categoria. */
import { todayLocal } from "@/core/budget/time";
import { addDays } from "@/core/ledger/home";
import {
  reviewGroups,
  type ReviewEntry,
  type ReviewGroup,
} from "@/core/ledger/review";
import type { Sql } from "./db.server";

/** Só o que ainda importa para entender os gastos de hoje. */
const DAYS = 185;

export async function loadReviewGroups(
  sql: Sql,
  userId: string,
): Promise<ReviewGroup[]> {
  const [entries, recurring] = await Promise.all([
    sql<ReviewEntry[]>`
      SELECT id, date, description, description_raw, amount, flow, category, status, entity, manual_fields
      FROM fin_entries
      WHERE user_id = ${userId} AND superseded = false AND entity = 'pessoal'
        AND flow IN ('expense', 'transfer') AND date >= ${addDays(todayLocal(), -DAYS)}
      ORDER BY date DESC, id`,
    sql<{ match_key: string | null; category: string }[]>`
      SELECT match_key, category FROM fin_recurring WHERE user_id = ${userId}`,
  ]);
  return reviewGroups([...entries], [...recurring]);
}

export interface GroupChoice {
  ids: string[];
  /** Chave do grupo; com ela, os próximos lançamentos iguais já chegam classificados. */
  key: string;
  category: string;
  entity: string;
  /** Nome dado pelo dono quando o banco não informou. */
  name: string | null;
  /** Saque que o dono disse em que gastou: passa a contar como gasto. */
  asExpense: boolean;
}

/** Quantos lançamentos mudaram. Tudo ou nada. */
export async function classifyGroup(
  sql: Sql,
  userId: string,
  g: GroupChoice,
): Promise<number> {
  const [category] = await sql`
    SELECT 1 FROM fin_categories WHERE user_id = ${userId} AND slug = ${g.category} AND active`;
  if (!category) throw new Error("Categoria não encontrada");
  const manual = [
    "category",
    "entity",
    ...(g.name ? ["description"] : []),
    ...(g.asExpense ? ["flow"] : []),
  ];
  return sql.begin(async (tx) => {
    const rows = await tx`
      UPDATE fin_entries SET
        category = ${g.category}, entity = ${g.entity}, status = 'classified',
        description = coalesce(${g.name}::text, description),
        flow = CASE WHEN ${g.asExpense} THEN 'expense' ELSE flow END,
        manual_fields = ARRAY(SELECT DISTINCT unnest(manual_fields || ${manual}::text[]))
      WHERE user_id = ${userId} AND id = ANY(${g.ids}::uuid[]) AND amount < 0
      RETURNING id`;
    if (rows.length && g.key) {
      // Atualiza também as regras por conta, que têm prioridade. Regra nova vale para qualquer conta: a mesma pessoa pode receber pelo Sicoob ou pelo Nubank.
      const old = await tx`
        UPDATE fin_rules SET category = ${g.category}, entity = ${g.entity}, active = true,
               clean_name = coalesce(${g.name}::text, clean_name)
        WHERE user_id = ${userId} AND match_key = ${g.key} RETURNING account_id`;
      if (!old.some((r) => r.account_id === null)) {
        await tx`
          INSERT INTO fin_rules (user_id, match_key, account_id, priority, entity, category, clean_name)
          VALUES (${userId}, ${g.key}, NULL, 50, ${g.entity}, ${g.category}, ${g.name})`;
      }
    }
    return rows.length;
  });
}

/** O dono disse que o saque não foi gasto (guardou, devolveu): não perguntar de novo. */
export async function keepAsTransfer(
  sql: Sql,
  userId: string,
  ids: string[],
): Promise<void> {
  await sql`
    UPDATE fin_entries SET manual_fields = ARRAY(SELECT DISTINCT unnest(manual_fields || '{flow}'::text[]))
    WHERE user_id = ${userId} AND id = ANY(${ids}::uuid[]) AND flow = 'transfer'`;
}
