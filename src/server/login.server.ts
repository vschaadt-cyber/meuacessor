/** Conferência de email e senha com limite de tentativas. Os cookies ficam com quem chama. */
import { createHash, randomBytes } from "node:crypto";
import { reserveLogin } from "@/core/auth/login-guard";
import { createLimiter } from "@/core/mcp/ratelimit";
import { verifyPassword } from "./auth.server";
import type { Sql } from "./db.server";

export const DEVICE_COOKIE = "acessor_device";
export const DEVICE_DAYS = 180;
export const loginLimiter = createLimiter();

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export const waitMessage = (seconds: number) =>
  `Muitas tentativas. Espere ${Math.ceil(seconds / 60)} min e tente de novo.`;

export async function attemptLogin(
  sql: Sql,
  input: {
    email: string;
    password: string;
    ip: string;
    deviceToken: string | null;
  },
) {
  const [user] = await sql<{ id: string; password_hash: string }[]>`
    SELECT id, password_hash FROM users WHERE email = ${input.email}`;
  let device: string | null = null;
  if (user && input.deviceToken) {
    const hash = sha256(input.deviceToken);
    const [known] = await sql`
      SELECT 1 FROM login_devices
      WHERE token_hash = ${hash} AND user_id = ${user.id} AND expires_at > now()`;
    if (known) device = hash;
  }
  const gate = reserveLogin(loginLimiter, {
    ip: input.ip,
    email: input.email,
    device,
  });
  if (!gate.ok)
    return { ok: false as const, error: waitMessage(gate.retryAfter) };
  // Mesma mensagem para email ou senha errados.
  if (!user || !(await verifyPassword(input.password, user.password_hash))) {
    return { ok: false as const, error: "Email ou senha incorretos." };
  }
  gate.success();

  let deviceToken = input.deviceToken;
  if (!device) {
    deviceToken = randomBytes(32).toString("base64url");
    await sql`DELETE FROM login_devices WHERE expires_at < now()`;
    await sql`
      INSERT INTO login_devices (token_hash, user_id, expires_at)
      VALUES (${sha256(deviceToken)}, ${user.id}, now() + make_interval(days => ${DEVICE_DAYS}))`;
  }
  return { ok: true as const, userId: user.id, deviceToken: deviceToken! };
}
