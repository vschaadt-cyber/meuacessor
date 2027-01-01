/** Bloco "Claude (conector)" da tela Minha conta. */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/server/middleware";

export const getConnector = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    const { sql, userId } = context;
    const { baseUrl } = await import("@/server/mcp/http.server");
    const [connections, calls, drafts] = await Promise.all([
      sql<
        {
          id: string;
          name: string;
          created_at: string;
          last_used_at: string | null;
        }[]
      >`
        SELECT g.id, c.name, g.created_at, g.last_used_at
        FROM mcp_grants g JOIN mcp_clients c ON c.id = g.client_id
        WHERE g.user_id = ${userId} AND g.revoked_at IS NULL
          AND EXISTS (SELECT 1 FROM mcp_tokens t WHERE t.grant_id = g.id AND t.kind = 'refresh'
                      AND t.used_at IS NULL AND t.expires_at > now())
        ORDER BY g.created_at DESC`,
      sql<
        { id: string; action: string; outcome: string; created_at: string }[]
      >`
        SELECT id::text, action, outcome, created_at FROM mcp_calls
        WHERE user_id = ${userId} ORDER BY created_at DESC, id DESC LIMIT 20`,
      sql<
        {
          id: string;
          payee: string;
          amount: number;
          due_date: string | null;
          method: string;
          note: string | null;
        }[]
      >`
        SELECT id, payee, amount, due_date, method, note FROM mcp_payment_drafts
        WHERE user_id = ${userId} AND status = 'draft' ORDER BY created_at DESC`,
    ]);
    const { registrationUntil } = await import("@/server/mcp/oauth.server");
    const base = baseUrl();
    return {
      url: base ? `${base}/mcp` : null,
      registrationUntil: await registrationUntil(sql),
      connections: [...connections],
      calls: [...calls],
      drafts: [...drafts],
    };
  });

export const allowNewConnection = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((i: { password: string }) =>
    z.object({ password: z.string().min(1).max(200) }).parse(i),
  )
  .handler(async ({ context, data }) => {
    const { openRegistration } = await import("@/server/mcp/oauth.server");
    return openRegistration(context.sql, context.userId, data.password);
  });

export const cutConnectorAccess = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    const { revokeAll } = await import("@/server/mcp/oauth.server");
    return { revoked: await revokeAll(context.sql, context.userId) };
  });

export const discardDraft = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((i: { id: string }) =>
    z.object({ id: z.string().uuid() }).parse(i),
  )
  .handler(async ({ context, data }) => {
    await context.sql`
      UPDATE mcp_payment_drafts SET status = 'discarded', discarded_at = now()
      WHERE id = ${data.id} AND user_id = ${context.userId}`;
    return { ok: true };
  });
