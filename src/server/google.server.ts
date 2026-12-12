/**
 * Login com Google (OAuth 2.0 / OpenID Connect), sem bibliotecas extras.
 * Só entram os emails listados em GOOGLE_ALLOWED_EMAILS.
 */
import { randomBytes } from "node:crypto";
import { db } from "./db.server";

export const GOOGLE_STATE_COOKIE = "acessor_google_state";

export function googleEnabled(): boolean {
  return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.APP_URL);
}

function redirectUri(): string {
  return `${process.env.APP_URL!.replace(/\/$/, "")}/auth/google/callback`;
}

function allowedEmails(): string[] {
  return (process.env.GOOGLE_ALLOWED_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function googleAuthStart(): { url: string; state: string } {
  const state = randomBytes(24).toString("base64url");
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  });
  return { url: `https://accounts.google.com/o/oauth2/v2/auth?${params}`, state };
}

/** Troca o código pela conta Google e devolve o id do usuário do app (ou um erro amigável). */
export async function googleAuthFinish(code: string): Promise<{ userId: string } | { error: string }> {
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: redirectUri(),
      grant_type: "authorization_code",
    }),
  });
  if (!tokenRes.ok) return { error: "Não foi possível falar com o Google. Tente de novo." };
  const { access_token } = (await tokenRes.json()) as { access_token?: string };
  if (!access_token) return { error: "O Google não confirmou o login." };

  const infoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${access_token}` },
  });
  if (!infoRes.ok) return { error: "Não foi possível ler a conta Google." };
  const info = (await infoRes.json()) as { sub?: string; email?: string; email_verified?: boolean };
  const email = info.email?.toLowerCase();
  if (!info.sub || !email || !info.email_verified) return { error: "Conta Google sem email verificado." };
  if (!allowedEmails().includes(email)) return { error: "Esta conta Google não tem acesso ao Meu Acessor." };

  const sql = db();
  const [linked] = await sql`SELECT id FROM users WHERE google_sub = ${info.sub} OR email = ${email} LIMIT 1`;
  if (linked) {
    await sql`UPDATE users SET google_sub = ${info.sub} WHERE id = ${linked.id}`;
    return { userId: linked.id as string };
  }
  // App de um dono só: o email autorizado entra na conta dona dos dados (a mais antiga).
  const [owner] = await sql`SELECT id FROM users ORDER BY created_at LIMIT 1`;
  if (!owner) return { error: "Nenhuma conta criada ainda." };
  await sql`UPDATE users SET google_sub = ${info.sub} WHERE id = ${owner.id}`;
  return { userId: owner.id as string };
}
