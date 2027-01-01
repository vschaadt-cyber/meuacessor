/** Edição de um lançamento à mão. Usado pela tela e pelo conector do Claude. */
import { defined, type Sql } from "./db.server";

export interface EntryPatch {
  category?: string;
  entity?: string;
  description?: string;
  flow?: string;
  status?: string;
}

/** false = lançamento não existe para este usuário. `learn` grava regra do estabelecimento. */
export async function applyEntryPatch(
  sql: Sql,
  userId: string,
  id: string,
  p: EntryPatch,
  learn: boolean,
): Promise<boolean> {
  const [current] = await sql`
    SELECT id, account_id, description, description_raw, category, entity, manual_fields
    FROM fin_entries WHERE id = ${id} AND user_id = ${userId}`;
  if (!current) return false;

  // Campos editados à mão viram autoridade: a classificação automática nunca mais sobrescreve.
  const manual = new Set<string>(
    ((current.manual_fields as string[] | null) ?? []).map(String),
  );
  for (const k of ["description", "category", "entity", "flow"] as const) {
    if (p[k] !== undefined) manual.add(k);
  }

  const patch = defined({
    category: p.category,
    entity: p.entity,
    description: p.description,
    flow: p.flow,
    status: p.status ?? "classified",
    manual_fields: [...manual],
  });
  await sql`UPDATE fin_entries SET ${sql(patch)} WHERE id = ${id} AND user_id = ${userId}`;

  // Aprende a edição como regra do estabelecimento naquele cartão/conta.
  if (learn && (p.entity || p.category || p.description)) {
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
  return true;
}
