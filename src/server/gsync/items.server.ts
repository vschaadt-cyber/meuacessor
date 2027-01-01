/** Mapa do que o app criou no Google. */
import type { Sql } from "../db.server";

export interface Item {
  key: string;
  google_id: string;
  hash: string;
  month: string | null;
}

export async function listItems(sql: Sql, userId: string): Promise<Item[]> {
  return [
    ...(await sql<
      Item[]
    >`SELECT key, google_id, hash, month FROM google_items WHERE user_id = ${userId}`),
  ];
}

export async function getItem(
  sql: Sql,
  userId: string,
  key: string,
): Promise<Item | null> {
  const [row] = await sql<Item[]>`
    SELECT key, google_id, hash, month FROM google_items WHERE user_id = ${userId} AND key = ${key}`;
  return row ?? null;
}

export async function putItem(
  sql: Sql,
  userId: string,
  key: string,
  googleId: string,
  hash = "",
  month: string | null = null,
) {
  await sql`
    INSERT INTO google_items (user_id, key, google_id, hash, month)
    VALUES (${userId}, ${key}, ${googleId}, ${hash}, ${month})
    ON CONFLICT (user_id, key) DO UPDATE SET google_id = EXCLUDED.google_id, hash = EXCLUDED.hash,
      month = EXCLUDED.month`;
}

export const dropItem = (sql: Sql, userId: string, key: string) =>
  sql`DELETE FROM google_items WHERE user_id = ${userId} AND key = ${key}`;
