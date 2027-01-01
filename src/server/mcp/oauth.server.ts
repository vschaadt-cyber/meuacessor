/**
 * Servidor de autorização do conector: registro (RFC 7591), consentimento, authorization code
 * + PKCE S256 e tokens opacos com rotação. Só o dono do app consegue autorizar.
 */
import {
  ALLOWED_REDIRECT_URIS,
  isAllowedRedirect,
  randomToken,
  safeEqual,
  sha256,
  verifyPkce,
} from "@/core/mcp/security";
import { createLimiter } from "@/core/mcp/ratelimit";
import { cleanText } from "@/core/mcp/sanitize";
import { verifyPassword } from "../auth.server";
import type { Sql } from "../db.server";

export const ACCESS_TTL_S = 3600;
export const REFRESH_TTL_S = 30 * 86400;
const CODE_TTL_S = 60;
const REQUEST_TTL_S = 600;
export const MAX_CLIENTS = 100;
export const REGISTRATION_MINUTES = 10;
export const MAX_REGISTRATIONS_WINDOW = 10;
/** Refresh repetido logo em seguida (pedidos simultâneos) não é tratado como cópia. */
export const REFRESH_GRACE_S = 10;
/** Tentativas de senha de quem já está logado (abrir a janela de registro). */
export const passwordLimiter = createLimiter();

export class OAuthError extends Error {
  constructor(
    public code: string,
    description: string,
    public status = 400,
  ) {
    super(description);
  }
}

const inSeconds = (s: number) => new Date(Date.now() + s * 1000);

/** App de um dono só: a conta mais antiga. */
export async function ownerId(sql: Sql): Promise<string | null> {
  const [o] = await sql`SELECT id FROM users ORDER BY created_at, id LIMIT 1`;
  return (o?.id as string | undefined) ?? null;
}

// ---- Registro ----

/** Fim da janela aberta pelo dono, ou null (registro recusado). */
export async function registrationUntil(sql: Sql): Promise<string | null> {
  const owner = await ownerId(sql);
  if (!owner) return null;
  const [w] = await sql`
    SELECT open_until FROM mcp_registration WHERE user_id = ${owner} AND open_until > now()`;
  return (w?.open_until as string | undefined) ?? null;
}

export const closedRegistration = () =>
  new OAuthError(
    "access_denied",
    "Novas conexões estão fechadas. No Meu Acessor, em Minha conta, permita uma nova conexão.",
    403,
  );

/** Só o dono, redigitando a senha. */
export async function openRegistration(
  sql: Sql,
  userId: string,
  password: string,
): Promise<{ ok: true; until: string } | { ok: false; error: string }> {
  if ((await ownerId(sql)) !== userId)
    return { ok: false, error: "Só o dono pode permitir." };
  const gate = passwordLimiter.take(userId, 5, 15 * 60_000);
  if (!gate.ok)
    return { ok: false, error: "Muitas tentativas. Espere 15 minutos." };
  const [u] = await sql`SELECT password_hash FROM users WHERE id = ${userId}`;
  if (!u || !(await verifyPassword(password, u.password_hash))) {
    return { ok: false, error: "Senha incorreta." };
  }
  const [w] = await sql`
    INSERT INTO mcp_registration (user_id, open_until)
    VALUES (${userId}, now() + make_interval(mins => ${REGISTRATION_MINUTES}))
    ON CONFLICT (user_id) DO UPDATE SET open_until = EXCLUDED.open_until
    RETURNING open_until`;
  return { ok: true, until: w.open_until as string };
}

export async function registerClient(sql: Sql, body: unknown) {
  const until = await registrationUntil(sql);
  if (!until) throw closedRegistration();
  const b = (body && typeof body === "object" ? body : {}) as Record<
    string,
    unknown
  >;
  const uris = b.redirect_uris;
  if (
    !Array.isArray(uris) ||
    uris.length === 0 ||
    uris.length > 5 ||
    !uris.every(isAllowedRedirect)
  ) {
    throw new OAuthError(
      "invalid_redirect_uri",
      `Só são aceitos os endereços de retorno do Claude: ${ALLOWED_REDIRECT_URIS.join(", ")}`,
    );
  }
  if (b.token_endpoint_auth_method && b.token_endpoint_auth_method !== "none") {
    throw new OAuthError(
      "invalid_client_metadata",
      "Só clientes públicos (token_endpoint_auth_method=none).",
    );
  }
  // Contar e inserir sob a mesma trava: pedidos em paralelo não furam o teto da janela.
  const { id, name } = await sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext('mcp_register'))`;
    await tx`
      DELETE FROM mcp_clients c WHERE c.created_at < now() - interval '1 day'
        AND NOT EXISTS (SELECT 1 FROM mcp_grants g WHERE g.client_id = c.id AND g.revoked_at IS NULL)`;
    const [n] = await tx`
      SELECT count(*)::int AS total,
             count(*) FILTER (
               WHERE created_at > ${until}::timestamptz - make_interval(mins => ${REGISTRATION_MINUTES})
             )::int AS in_window
      FROM mcp_clients`;
    if (n.total >= MAX_CLIENTS || n.in_window >= MAX_REGISTRATIONS_WINDOW) {
      throw new OAuthError(
        "temporarily_unavailable",
        "Muitos registros. Tente mais tarde.",
        429,
      );
    }
    const id = randomToken(18);
    const name =
      (typeof b.client_name === "string" && b.client_name.trim()) ||
      "Cliente sem nome";
    await tx`INSERT INTO mcp_clients (id, name, redirect_uris) VALUES (${id}, ${name}, ${uris as string[]})`;
    return { id, name };
  });
  return {
    client_id: id,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: name,
    redirect_uris: uris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  };
}

export async function findClient(sql: Sql, id: string) {
  // Formato dos ids que este servidor emite (evita, entre outros, byte NUL no banco).
  if (!/^[A-Za-z0-9_-]{24}$/.test(id)) return null;
  const [c] = await sql<
    { id: string; name: string; redirect_uris: string[] }[]
  >`
    SELECT id, name, redirect_uris FROM mcp_clients WHERE id = ${id}`;
  return c ?? null;
}

// ---- Consentimento ----

/** Guarda o pedido validado; a tela só devolve o id e o token anti-CSRF. */
export async function createAuthRequest(
  sql: Sql,
  r: {
    userId: string;
    clientId: string;
    redirectUri: string;
    state: string | null;
    challenge: string;
  },
) {
  const id = randomToken();
  const csrf = randomToken();
  await sql`DELETE FROM mcp_auth_requests WHERE expires_at < now()`;
  await sql`
    INSERT INTO mcp_auth_requests (id_hash, csrf_hash, user_id, client_id, redirect_uri, state, code_challenge, expires_at)
    VALUES (${sha256(id)}, ${sha256(csrf)}, ${r.userId}, ${r.clientId}, ${r.redirectUri}, ${r.state},
            ${r.challenge}, ${inSeconds(REQUEST_TTL_S)})`;
  return { id, csrf };
}

export type Decision =
  | { result: "expired" }
  | { result: "wrong_password" }
  | { result: "denied"; redirectUri: string; state: string | null }
  | {
      result: "approved";
      redirectUri: string;
      state: string | null;
      code: string;
    };

/** Autorizar exige o pedido válido, o CSRF, o mesmo usuário logado e a senha de novo. */
export async function decideConsent(
  sql: Sql,
  d: {
    requestId: string;
    csrf: string;
    userId: string;
    password: string;
    approve: boolean;
  },
): Promise<Decision> {
  const key = sha256(d.requestId);
  const [r] = await sql`
    SELECT csrf_hash, user_id, client_id, redirect_uri, state, code_challenge
    FROM mcp_auth_requests WHERE id_hash = ${key} AND expires_at > now()`;
  if (!r || r.user_id !== d.userId || !safeEqual(r.csrf_hash, sha256(d.csrf)))
    return { result: "expired" };
  if ((await ownerId(sql)) !== d.userId) return { result: "expired" };

  if (d.approve) {
    const [u] =
      await sql`SELECT password_hash FROM users WHERE id = ${d.userId}`;
    if (!u || !(await verifyPassword(d.password, u.password_hash)))
      return { result: "wrong_password" };
  }
  // Uso único: só quem apagar a linha segue adiante.
  const taken =
    await sql`DELETE FROM mcp_auth_requests WHERE id_hash = ${key} RETURNING 1`;
  if (!taken.length) return { result: "expired" };
  const base = {
    redirectUri: r.redirect_uri as string,
    state: r.state as string | null,
  };
  if (!d.approve) return { result: "denied", ...base };

  const code = randomToken();
  await sql.begin(async (tx) => {
    const [g] = await tx`
      INSERT INTO mcp_grants (user_id, client_id) VALUES (${d.userId}, ${r.client_id}) RETURNING id`;
    await tx`
      INSERT INTO mcp_codes (code_hash, grant_id, redirect_uri, code_challenge, expires_at)
      VALUES (${sha256(code)}, ${g.id}, ${r.redirect_uri}, ${r.code_challenge}, ${inSeconds(CODE_TTL_S)})`;
  });
  return { result: "approved", code, ...base };
}

// ---- Tokens ----

async function issueTokens(sql: Sql, grantId: string) {
  const access = `mat_${randomToken()}`;
  const refresh = `mrt_${randomToken()}`;
  await sql`DELETE FROM mcp_tokens WHERE grant_id = ${grantId} AND expires_at < now()`;
  await sql`
    INSERT INTO mcp_tokens (token_hash, grant_id, kind, expires_at) VALUES
      (${sha256(access)}, ${grantId}, 'access', ${inSeconds(ACCESS_TTL_S)}),
      (${sha256(refresh)}, ${grantId}, 'refresh', ${inSeconds(REFRESH_TTL_S)})`;
  return {
    access_token: access,
    token_type: "Bearer",
    expires_in: ACCESS_TTL_S,
    refresh_token: refresh,
    scope: "financas",
  };
}

const revokeGrant = async (sql: Sql, grantId: string) => {
  await sql`UPDATE mcp_grants SET revoked_at = coalesce(revoked_at, now()) WHERE id = ${grantId}`;
  await sql`DELETE FROM mcp_tokens WHERE grant_id = ${grantId}`;
};

const badGrant = () =>
  new OAuthError(
    "invalid_grant",
    "Código ou token inválido, vencido ou já usado.",
  );

/**
 * Trocas de uma mesma conexão são feitas em fila (trava na linha dela). `null` = recusar; o erro
 * sai depois do commit, para a revogação não ser desfeita.
 */
async function inGrant<T>(
  sql: Sql,
  grantId: string,
  run: (tx: Sql, revoked: boolean) => Promise<T | null>,
): Promise<T> {
  const result = await sql.begin(async (tx) => {
    const [g] =
      await tx`SELECT revoked_at FROM mcp_grants WHERE id = ${grantId} FOR UPDATE`;
    return g ? run(tx as unknown as Sql, !!g.revoked_at) : null;
  });
  if (result === null) throw badGrant();
  return result as T;
}

export async function exchangeCode(
  sql: Sql,
  p: { code: string; clientId: string; redirectUri: string; verifier: string },
) {
  const hash = sha256(p.code);
  const [found] = await sql`
    SELECT c.grant_id, g.client_id FROM mcp_codes c JOIN mcp_grants g ON g.id = c.grant_id
    WHERE c.code_hash = ${hash}`;
  if (!found || found.client_id !== p.clientId) throw badGrant();
  return inGrant(sql, found.grant_id, async (tx, revoked) => {
    const [c] = await tx`
      SELECT redirect_uri, code_challenge, used_at, expires_at > clock_timestamp() AS live
      FROM mcp_codes WHERE code_hash = ${hash}`;
    if (!c || revoked) return null;
    // Código apresentado duas vezes: alguém o copiou; derruba o que saiu dele.
    if (c.used_at) {
      await revokeGrant(tx, found.grant_id);
      return null;
    }
    if (!c.live || c.redirect_uri !== p.redirectUri) return null;
    if (!verifyPkce(p.verifier, c.code_challenge)) return null;
    await tx`UPDATE mcp_codes SET used_at = clock_timestamp() WHERE code_hash = ${hash}`;
    return issueTokens(tx, found.grant_id);
  });
}

export async function refreshTokens(
  sql: Sql,
  p: { token: string; clientId: string },
) {
  const hash = sha256(p.token);
  const [found] = await sql`
    SELECT t.grant_id, g.client_id FROM mcp_tokens t JOIN mcp_grants g ON g.id = t.grant_id
    WHERE t.token_hash = ${hash} AND t.kind = 'refresh'`;
  if (!found || found.client_id !== p.clientId) throw badGrant();
  const grantId = found.grant_id as string;
  return inGrant(sql, grantId, async (tx, revoked) => {
    const [t] = await tx`
      SELECT used_at, expires_at > clock_timestamp() AS live,
             used_at > clock_timestamp() - make_interval(secs => ${REFRESH_GRACE_S}) AS recent
      FROM mcp_tokens WHERE token_hash = ${hash}`;
    if (!t || revoked) return null;
    if (t.used_at) {
      // Pedido gêmeo, logo em seguida: emite outro par sem invalidar o que acabou de sair.
      if (t.recent && t.live) return issueTokens(tx, grantId);
      // Refresh antigo reaparecendo = possível cópia.
      await revokeGrant(tx, grantId);
      return null;
    }
    if (!t.live) return null;
    await tx`UPDATE mcp_tokens SET used_at = clock_timestamp() WHERE token_hash = ${hash}`;
    // Refresh "irmão" (emitido na tolerância) morre aqui; se reaparecer, é tratado como cópia.
    await tx`
      UPDATE mcp_tokens SET used_at = clock_timestamp() - interval '1 hour'
      WHERE grant_id = ${grantId} AND kind = 'refresh' AND used_at IS NULL`;
    // O access token anterior deixa de valer junto.
    await tx`DELETE FROM mcp_tokens WHERE grant_id = ${grantId} AND kind = 'access'`;
    return issueTokens(tx, grantId);
  });
}

export interface AccessInfo {
  userId: string;
  grantId: string;
}

export async function checkAccessToken(
  sql: Sql,
  token: string,
): Promise<AccessInfo | null> {
  const [row] = await sql`
    SELECT g.id, g.user_id FROM mcp_tokens t JOIN mcp_grants g ON g.id = t.grant_id
    WHERE t.token_hash = ${sha256(token)} AND t.kind = 'access'
      AND t.expires_at > now() AND g.revoked_at IS NULL`;
  if (!row) return null;
  await sql`
    UPDATE mcp_grants SET last_used_at = now()
    WHERE id = ${row.id} AND (last_used_at IS NULL OR last_used_at < now() - interval '1 minute')`;
  return { userId: row.user_id as string, grantId: row.id as string };
}

/** "Cortar o acesso": nenhum token, código ou pedido pendente continua valendo. */
export async function revokeAll(sql: Sql, userId: string): Promise<number> {
  return sql.begin(async (tx) => {
    const grants = await tx`
      UPDATE mcp_grants SET revoked_at = now()
      WHERE user_id = ${userId} AND revoked_at IS NULL RETURNING id`;
    await tx`DELETE FROM mcp_tokens WHERE grant_id IN (SELECT id FROM mcp_grants WHERE user_id = ${userId})`;
    await tx`DELETE FROM mcp_codes WHERE grant_id IN (SELECT id FROM mcp_grants WHERE user_id = ${userId})`;
    await tx`DELETE FROM mcp_auth_requests WHERE user_id = ${userId}`;
    await tx`DELETE FROM mcp_registration WHERE user_id = ${userId}`;
    return grants.length;
  }) as Promise<number>;
}
