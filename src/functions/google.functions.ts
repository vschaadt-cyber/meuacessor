/** Bloco "Google Agenda e Drive" da Minha conta e anexos das contas do mês. Nunca devolve token. */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/server/middleware";

export const getGoogleStatus = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    const { missingConfig, CALLBACK_PATH } =
      await import("@/server/gsync/auth.server");
    const missing = missingConfig();
    const [row] = await context.sql`
      SELECT status, last_sync_at FROM google_connections WHERE user_id = ${context.userId}`;
    const appUrl = process.env.APP_URL?.replace(/\/$/, "");
    return {
      missing,
      redirectUri: appUrl ? `${appUrl}${CALLBACK_PATH}` : null,
      status: (row?.status ?? "disconnected") as
        "connected" | "revoked" | "disconnected",
      lastSyncAt: (row?.last_sync_at ?? null) as string | null,
    };
  });

/** Pede a senha: uma sessão roubada não pode ligar outra conta Google e receber os dados. */
export const connectGoogle = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((i: { password: string }) =>
    z.object({ password: z.string().min(1).max(200) }).parse(i),
  )
  .handler(async ({ context, data }) => {
    const { setCookie } = await import("@tanstack/react-start/server");
    const { verifyPassword } = await import("@/server/auth.server");
    const { ownerId, passwordLimiter } =
      await import("@/server/mcp/oauth.server");
    const g = await import("@/server/gsync/auth.server");
    const { sql, userId } = context;
    const fail = (error: string) => ({ ok: false as const, error });
    if (g.missingConfig().length)
      return fail("O Google ainda não foi configurado no servidor.");
    if ((await ownerId(sql)) !== userId)
      return fail("Só o dono pode conectar.");
    if (!passwordLimiter.take(userId, 5, 15 * 60_000).ok)
      return fail("Muitas tentativas. Espere 15 minutos.");
    const [u] = await sql`SELECT password_hash FROM users WHERE id = ${userId}`;
    if (!u || !(await verifyPassword(data.password, u.password_hash)))
      return fail("Senha incorreta.");
    const { url, state } = await g.startConnect(sql, userId);
    setCookie(g.STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: g.CALLBACK_PATH,
      maxAge: 600,
    });
    return { ok: true as const, url };
  });

export const disconnectGoogle = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    const { disconnect } = await import("@/server/gsync/auth.server");
    return disconnect(context.sql, context.userId);
  });

export const syncGoogleNow = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    const { syncGoogle } = await import("@/server/gsync/sync.server");
    return { result: await syncGoogle(context.sql, context.userId) };
  });

export const attachBillFile = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((data: unknown) => {
    if (!(data instanceof FormData)) throw new Error("Envio inválido");
    const file = data.get("file");
    const meta = z
      .object({
        kind: z.enum(["fatura", "recorrente"]),
        ref_id: z.string().uuid(),
        month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
      })
      .parse({
        kind: data.get("kind"),
        ref_id: data.get("ref_id"),
        month: data.get("month"),
      });
    if (!(file instanceof File) || file.size > 5 * 1024 * 1024)
      throw new Error("O arquivo precisa ter até 5 MB.");
    return { ...meta, file };
  })
  .handler(async ({ context, data }) => {
    const { attachToBill } = await import("@/server/gsync/attach.server");
    const { file, ...meta } = data;
    return attachToBill(context.sql, context.userId, {
      ...meta,
      bytes: new Uint8Array(await file.arrayBuffer()),
    });
  });
