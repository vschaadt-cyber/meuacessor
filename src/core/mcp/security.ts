/** Regras puras do OAuth do conector. Sem banco nem rede. */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Únicos endereços para onde um código de autorização pode ir: os apps do Claude
 * (claude.ai, celular, desktop). Loopback (Claude Code) não é aceito de propósito.
 */
export const ALLOWED_REDIRECT_URIS: readonly string[] = [
  "https://claude.ai/api/mcp/auth_callback",
];

export const SCOPE = "financas";

export const isAllowedRedirect = (uri: unknown): uri is string =>
  typeof uri === "string" && ALLOWED_REDIRECT_URIS.includes(uri);

export const sha256 = (s: string) =>
  createHash("sha256").update(s).digest("hex");

export const randomToken = (bytes = 32) =>
  randomBytes(bytes).toString("base64url");

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** code_challenge S256 válido: 43 caracteres base64url. */
export const isValidChallenge = (c: unknown): c is string =>
  typeof c === "string" && /^[A-Za-z0-9_-]{43}$/.test(c);

/** PKCE S256 (RFC 7636): BASE64URL(SHA256(verifier)) == challenge. */
export function verifyPkce(verifier: unknown, challenge: string): boolean {
  if (
    typeof verifier !== "string" ||
    !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)
  )
    return false;
  return safeEqual(
    createHash("sha256").update(verifier).digest("base64url"),
    challenge,
  );
}

/** O `resource` (RFC 8707), quando vem, precisa ser o nosso endereço MCP. */
export function isOurResource(
  value: string | null | undefined,
  resource: string,
): boolean {
  if (!value) return true;
  try {
    const norm = (u: string) => {
      const x = new URL(u);
      return x.hash || x.search
        ? ""
        : `${x.origin}${x.pathname.replace(/\/$/, "")}`;
    };
    return norm(value) === norm(resource);
  } catch {
    return false;
  }
}
