/**
 * Autorização do Google para Agenda e Drive, separada do login (google.server.ts).
 * O token nunca vai para log nem para a resposta de uma requisição.
 * Endpoints conforme a biblioteca oficial google-auth-library e docs/fase3-google.md.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  decryptToken,
  encryptToken,
  revokeToken,
} from "../../../scripts/google-token.mjs";
import type { Sql } from "../db.server";

export const SCOPES = [
  // Cria o calendário "Meu Acessor" e mexe só nele (calendar.events não permite criar calendário).
  "https://www.googleapis.com/auth/calendar.app.created",
  // Só os arquivos e pastas que o próprio app cria.
  "https://www.googleapis.com/auth/drive.file",
];
export const STATE_COOKIE = "acessor_google_connect";
export const CALLBACK_PATH = "/auth/google/agenda";
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const TIMEOUT_MS = 20_000;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const timeout = () => AbortSignal.timeout(TIMEOUT_MS);

/** Variáveis que faltam (nomes, nunca valores). Vazio = pronto para conectar. */
export function missingConfig(): string[] {
  const missing = [
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "APP_URL",
  ].filter((n) => !process.env[n]);
  if ((process.env.GOOGLE_TOKEN_KEY ?? "").length < 32)
    missing.push("GOOGLE_TOKEN_KEY");
  return missing;
}

const redirectUri = () =>
  `${process.env.APP_URL!.replace(/\/$/, "")}${CALLBACK_PATH}`;

export { decryptToken, encryptToken };

// ---- Consentimento ----

export async function startConnect(
  sql: Sql,
  userId: string,
): Promise<{ url: string; state: string }> {
  const state = randomBytes(32).toString("base64url");
  await sql`DELETE FROM google_oauth_states WHERE expires_at < now() OR user_id = ${userId}`;
  await sql`
    INSERT INTO google_oauth_states (state_hash, user_id, expires_at)
    VALUES (${sha256(state)}, ${userId}, now() + interval '10 minutes')`;
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline", // pede refresh token
    prompt: "consent", // sem isto o Google não manda o refresh token de novo
    state,
  });
  return { url: `${AUTH_URL}?${params}`, state };
}

export type ConnectResult = "ok" | "expired" | "denied" | "scopes" | "failed";

/** Volta do Google: confere o state (cookie, banco e usuário logado) e guarda o token cifrado. */
export async function finishConnect(
  sql: Sql,
  input: {
    userId: string;
    code: string | null;
    state: string | null;
    cookieState: string | null;
  },
): Promise<ConnectResult> {
  const { userId, code, state, cookieState } = input;
  if (missingConfig().length || !state || !cookieState || state !== cookieState)
    return "expired";
  const [pending] = await sql`
    DELETE FROM google_oauth_states
    WHERE state_hash = ${sha256(state)} AND user_id = ${userId} AND expires_at > now()
    RETURNING user_id`;
  if (!pending) return "expired";
  if (!code) return "denied";

  let body: { refresh_token?: string; scope?: string };
  try {
    const res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID!,
        client_secret: process.env.GOOGLE_CLIENT_SECRET!,
        redirect_uri: redirectUri(),
        grant_type: "authorization_code",
      }),
      signal: timeout(),
    });
    if (!res.ok) return "failed";
    body = await res.json();
  } catch {
    return "failed";
  }
  if (!body.refresh_token) return "failed";
  // O usuário pode desmarcar permissões na tela do Google: sem as duas não serve.
  const granted = (body.scope ?? "").split(" ");
  if (!SCOPES.every((s) => granted.includes(s))) {
    await revokeToken(body.refresh_token);
    return "scopes";
  }
  const enc = encryptToken(body.refresh_token, userId);
  await sql`
    INSERT INTO google_connections (user_id, refresh_token_enc) VALUES (${userId}, ${enc})
    ON CONFLICT (user_id) DO UPDATE SET refresh_token_enc = ${enc}, status = 'connected',
      connected_at = now(), sync_started_at = NULL, sync_pending = false`;
  await resolveNotices(sql, userId);
  return "ok";
}

export const resolveNotices = (sql: Sql, userId: string) => sql`
  UPDATE fin_notices SET resolved_at = now()
  WHERE user_id = ${userId} AND kind = 'google_failed' AND resolved_at IS NULL`;

/** Revoga no Google e apaga o token daqui (mesmo que o Google não responda). */
export async function disconnect(
  sql: Sql,
  userId: string,
): Promise<{ revoked: boolean }> {
  const [row] = await sql`
    SELECT refresh_token_enc FROM google_connections WHERE user_id = ${userId}`;
  let revoked = true;
  if (row?.refresh_token_enc) {
    try {
      revoked = await revokeToken(decryptToken(row.refresh_token_enc, userId));
    } catch {
      revoked = false; // chave trocada: não dá para ler o token
    }
  }
  await sql`
    UPDATE google_connections SET refresh_token_enc = NULL, status = 'disconnected'
    WHERE user_id = ${userId}`;
  // Autorização começada antes não pode terminar depois.
  await sql`DELETE FROM google_oauth_states WHERE user_id = ${userId}`;
  await resolveNotices(sql, userId);
  return { revoked };
}

/** O acesso acabou (revogado, vencido ou ilegível): só o dono resolve, reconectando. */
export class RevokedError extends Error {}

export async function accessToken(
  userId: string,
  encrypted: string,
): Promise<string> {
  let refresh: string;
  try {
    refresh = decryptToken(encrypted, userId);
  } catch {
    throw new RevokedError("token ilegível");
  }
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      refresh_token: refresh,
      grant_type: "refresh_token",
    }),
    signal: timeout(),
  });
  const body = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    error?: string;
  };
  if (body.error === "invalid_grant") throw new RevokedError("invalid_grant");
  if (!res.ok || !body.access_token) throw new Error(`token ${res.status}`);
  return body.access_token;
}
