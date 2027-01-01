import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const getSessionUser = createServerFn({ method: "GET" }).handler(
  async () => {
    const { currentUser, renewSession } = await import("@/server/auth.server");
    const user = await currentUser();
    if (user) await renewSession();
    return user;
  },
);

/** Quais formas de login estão ligadas (para a tela de login). */
export const getAuthOptions = createServerFn({ method: "GET" }).handler(async () => {
  const { googleEnabled } = await import("@/server/google.server");
  return { google: googleEnabled() };
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

export const login = createServerFn({ method: "POST" })
  .inputValidator((input: z.infer<typeof loginSchema>) =>
    loginSchema.parse(input),
  )
  .handler(async ({ data }) => {
    const { db } = await import("@/server/db.server");
    const { createSession } = await import("@/server/auth.server");
    const { attemptLogin, DEVICE_COOKIE, DEVICE_DAYS } = await import("@/server/login.server");
    const { getCookie, setCookie, getRequestHeader } = await import("@tanstack/react-start/server");
    const { clientIpFrom } = await import("@/core/auth/login-guard");
    const res = await attemptLogin(db(), {
      ...data,
      ip: clientIpFrom(getRequestHeader("x-forwarded-for")),
      deviceToken: getCookie(DEVICE_COOKIE) ?? null,
    });
    if (!res.ok) return { ok: false as const, error: res.error };
    setCookie(DEVICE_COOKIE, res.deviceToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: DEVICE_DAYS * 86400,
    });
    await createSession(res.userId);
    return { ok: true as const };
  });

export const logout = createServerFn({ method: "POST" }).handler(async () => {
  const { destroySession } = await import("@/server/auth.server");
  await destroySession();
  return { ok: true };
});

const changePasswordSchema = z
  .object({
    current: z.string().min(1, "Informe a senha atual"),
    next: z.string().min(10, "A nova senha precisa ter pelo menos 10 caracteres").max(200),
  })
  .refine((d) => d.current !== d.next, { message: "A nova senha precisa ser diferente da atual", path: ["next"] });

/** Troca a senha do usuário logado e encerra as outras sessões. */
export const changePassword = createServerFn({ method: "POST" })
  .inputValidator((input: z.infer<typeof changePasswordSchema>) => {
    const r = changePasswordSchema.safeParse(input);
    if (!r.success) throw new Error(r.error.issues[0]?.message ?? "Dados inválidos");
    return r.data;
  })
  .handler(async ({ data }) => {
    const { db } = await import("@/server/db.server");
    const { currentUser, verifyPassword, hashPassword, destroySession, createSession } = await import(
      "@/server/auth.server"
    );
    const user = await currentUser();
    if (!user) throw new Error("Faça login novamente.");
    const { loginLimiter, waitMessage } = await import("@/server/login.server");
    const gate = loginLimiter.take(`change:${user.id}`, 5, 15 * 60_000);
    if (!gate.ok) return { ok: false as const, error: waitMessage(gate.retryAfter) };
    const sql = db();
    const [row] = await sql<{ password_hash: string }[]>`SELECT password_hash FROM users WHERE id = ${user.id}`;
    if (!row || !(await verifyPassword(data.current, row.password_hash))) {
      return { ok: false as const, error: "Senha atual incorreta." };
    }
    const hash = await hashPassword(data.next);
    await sql`UPDATE users SET password_hash = ${hash} WHERE id = ${user.id}`;
    // Derruba todas as sessões (outros aparelhos) e abre uma nova aqui.
    await destroySession();
    await sql`DELETE FROM sessions WHERE user_id = ${user.id}`;
    const { revokeAll } = await import("@/server/mcp/oauth.server");
    await revokeAll(sql, user.id);
    await sql`DELETE FROM login_devices WHERE user_id = ${user.id}`;
    await createSession(user.id);
    return { ok: true as const };
  });
