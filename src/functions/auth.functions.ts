import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const getSessionUser = createServerFn({ method: "GET" }).handler(
  async () => {
    const { currentUser } = await import("@/server/auth.server");
    return currentUser();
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
    const { verifyPassword, createSession } =
      await import("@/server/auth.server");
    const rows = await db()<{ id: string; password_hash: string }[]>`
      SELECT id, password_hash FROM users WHERE email = ${data.email}`;
    const user = rows[0];
    // Mesma mensagem para email ou senha errados.
    if (!user || !(await verifyPassword(data.password, user.password_hash))) {
      return { ok: false as const, error: "Email ou senha incorretos." };
    }
    await createSession(user.id);
    return { ok: true as const };
  });

export const logout = createServerFn({ method: "POST" }).handler(async () => {
  const { destroySession } = await import("@/server/auth.server");
  await destroySession();
  return { ok: true };
});
