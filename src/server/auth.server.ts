import {
  randomBytes,
  scrypt as scryptCb,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { promisify } from "node:util";
import {
  getCookie,
  setCookie,
  deleteCookie,
} from "@tanstack/react-start/server";
import { db } from "./db.server";

const scrypt = promisify(scryptCb) as (
  pw: string,
  salt: Buffer,
  len: number,
) => Promise<Buffer>;

export const SESSION_COOKIE = "acessor_session";
/**
 * Senha uma vez por aparelho: a sessão se renova a cada dia de uso e só cai depois de um ano
 * sem abrir o app (os navegadores não guardam cookie por mais de 400 dias).
 */
const SESSION_DAYS = 365;

// ---- Senhas (scrypt, formato "scrypt$salt$hash" em base64) ----

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const [algo, saltB64, hashB64] = stored.split("$");
  if (algo !== "scrypt" || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64");
  const actual = await scrypt(
    password,
    Buffer.from(saltB64, "base64"),
    expected.length,
  );
  return timingSafeEqual(expected, actual);
}

// ---- Sessões (token aleatório no cookie; hash dele no banco) ----

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Cria a sessão no banco e devolve o token (para quem monta o cookie à mão). */
export async function newSession(userId: string): Promise<{ token: string; expires: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000);
  await db()`INSERT INTO sessions (id, user_id, expires_at) VALUES (${sha256(token)}, ${userId}, ${expires})`;
  return { token, expires };
}

/** Cabeçalho Set-Cookie da sessão, para respostas montadas à mão (ex.: login com Google). */
export function sessionCookieHeader(token: string, expires: Date): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Expires=${expires.toUTCString()}${secure}`;
}

export async function createSession(userId: string): Promise<void> {
  const { token, expires } = await newSession(userId);
  writeSessionCookie(token, expires);
}

function writeSessionCookie(token: string, expires: Date) {
  setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires,
  });
}

/** Empurra a validade da sessão em uso, no máximo uma vez por dia. */
export async function renewSession(): Promise<void> {
  const token = getCookie(SESSION_COOKIE);
  if (!token) return;
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000);
  const [renewed] = await db()`
    UPDATE sessions SET expires_at = ${expires}
    WHERE id = ${sha256(token)} AND expires_at > now()
      AND expires_at < ${new Date(expires.getTime() - 86400_000)}
    RETURNING id`;
  if (renewed) writeSessionCookie(token, expires);
}

export interface SessionUser {
  id: string;
  email: string;
  name: string | null;
}

export async function currentUser(): Promise<SessionUser | null> {
  const token = getCookie(SESSION_COOKIE);
  if (!token) return null;
  const rows = await db()<SessionUser[]>`
    SELECT u.id, u.email, u.name
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.id = ${sha256(token)} AND s.expires_at > now()`;
  return rows[0] ?? null;
}

export async function destroySession(): Promise<void> {
  const token = getCookie(SESSION_COOKIE);
  if (token) await db()`DELETE FROM sessions WHERE id = ${sha256(token)}`;
  deleteCookie(SESSION_COOKIE, { path: "/" });
}
