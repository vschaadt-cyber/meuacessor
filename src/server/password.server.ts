/** Senha trocada: tudo que dava acesso à conta cai. (scripts/create-user.mjs faz o mesmo.) */
import type { Sql } from "./db.server";
import { disconnect } from "./gsync/auth.server";
import { revokeAll } from "./mcp/oauth.server";

export async function cutAllAccess(sql: Sql, userId: string): Promise<void> {
  await sql`DELETE FROM sessions WHERE user_id = ${userId}`;
  await revokeAll(sql, userId);
  await sql`DELETE FROM login_devices WHERE user_id = ${userId}`;
  // Apaga o token mesmo se o Google não responder.
  await disconnect(sql, userId);
}
