/**
 * Rotas HTTP do conector (descoberta, OAuth e MCP). Fica antes do app (src/server.ts):
 * são endereços de máquina, sem CORS e sem nada das telas.
 */
import { createHash } from "node:crypto";
import {
  isAllowedRedirect,
  isOurResource,
  isValidChallenge,
  SCOPE,
} from "@/core/mcp/security";
import { createLimiter } from "@/core/mcp/ratelimit";
import { clientIpFrom } from "@/core/auth/login-guard";
import { SESSION_COOKIE } from "../auth.server";
import { db, type Sql } from "../db.server";
import { consentPage, errorPage } from "./consent-page";
import {
  checkAccessToken,
  closedRegistration,
  createAuthRequest,
  decideConsent,
  exchangeCode,
  findClient,
  OAuthError,
  ownerId,
  refreshTokens,
  registerClient,
  registrationUntil,
} from "./oauth.server";
import { handleRpc } from "./protocol.server";

export const limiter = createLimiter();
const MIN = 60_000;

/** Endereço público do app, sem barra no fim. Sem APP_URL o conector fica desligado. */
export const baseUrl = () =>
  process.env.APP_URL ? new URL(process.env.APP_URL).origin : null;

const json = (
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
) =>
  new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: {
      ...(body === null ? {} : { "Content-Type": "application/json" }),
      "Cache-Control": "no-store",
      ...headers,
    },
  });

const html = (body: string, status = 200) =>
  new Response(body, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      // form-action vale também para o redirecionamento de volta ao Claude.
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://claude.ai; frame-ancestors 'none'; base-uri 'none'",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "same-origin",
    },
  });

const redirect = (location: string) =>
  new Response(null, {
    status: 303,
    headers: { Location: location, "Cache-Control": "no-store" },
  });

const tooMany = (retryAfter: number) =>
  json(
    {
      error: "temporarily_unavailable",
      error_description: "Muitas tentativas.",
    },
    429,
    {
      "Retry-After": String(retryAfter),
    },
  );

const clientIp = (r: Request) => clientIpFrom(r.headers.get("x-forwarded-for"));

async function readBody(request: Request, max: number): Promise<string | null> {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function handleMcpHttp(
  request: Request,
  sql: Sql = db(),
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const base = baseUrl();
  if (!base)
    return json({ error: "Conector desligado: APP_URL não configurada." }, 404);
  const resource = `${base}/mcp`;
  const ip = clientIp(request);
  const method = request.method;

  if (path === "/mcp") return mcp(request, sql, base, ip);

  if (
    method === "GET" &&
    /^\/\.well-known\/oauth-protected-resource(\/mcp)?$/.test(path)
  ) {
    return json({
      resource,
      authorization_servers: [base],
      scopes_supported: [SCOPE],
      bearer_methods_supported: ["header"],
      resource_name: "Meu Acessor",
    });
  }
  if (method === "GET" && path === "/.well-known/oauth-authorization-server") {
    return json({
      issuer: base,
      authorization_endpoint: `${base}/oauth/authorize`,
      token_endpoint: `${base}/oauth/token`,
      registration_endpoint: `${base}/oauth/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      scopes_supported: [SCOPE, "offline_access"],
      authorization_response_iss_parameter_supported: true,
    });
  }

  if (path === "/oauth/register" && method === "POST") {
    // Fechado é recusado antes de contar: quem está de fora não gasta o limite de ninguém.
    if (!(await registrationUntil(sql))) {
      return oauthJson(async () => {
        throw closedRegistration();
      });
    }
    const gate = limiter.take(`reg:${ip}`, 6, 10 * MIN);
    if (!gate.ok) return tooMany(gate.retryAfter);
    const raw = await readBody(request, 8_000);
    if (raw === null) return json({ error: "invalid_client_metadata" }, 413);
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return json({ error: "invalid_client_metadata" }, 400);
    }
    return oauthJson(async () => json(await registerClient(sql, body), 201));
  }

  if (path === "/oauth/token" && method === "POST") {
    const gate = limiter.take(`token:${ip}`, 60, MIN);
    if (!gate.ok) return tooMany(gate.retryAfter);
    const raw = await readBody(request, 8_000);
    if (
      raw === null ||
      !request.headers
        .get("content-type")
        ?.startsWith("application/x-www-form-urlencoded")
    ) {
      return json({ error: "invalid_request" }, 400);
    }
    const f = new URLSearchParams(raw);
    return oauthJson(async () => {
      const clientId = f.get("client_id") ?? "";
      if (!(await findClient(sql, clientId))) {
        throw new OAuthError("invalid_client", "Cliente desconhecido.", 401);
      }
      if (!isOurResource(f.get("resource"), resource)) {
        throw new OAuthError("invalid_target", "resource não é este servidor.");
      }
      const grant = f.get("grant_type");
      if (grant === "authorization_code") {
        return json(
          await exchangeCode(sql, {
            clientId,
            code: f.get("code") ?? "",
            redirectUri: f.get("redirect_uri") ?? "",
            verifier: f.get("code_verifier") ?? "",
          }),
        );
      }
      if (grant === "refresh_token") {
        return json(
          await refreshTokens(sql, {
            clientId,
            token: f.get("refresh_token") ?? "",
          }),
        );
      }
      throw new OAuthError(
        "unsupported_grant_type",
        "grant_type não suportado.",
      );
    });
  }

  if (path === "/oauth/authorize") {
    if (method === "GET") return authorizeGet(request, sql, base);
    if (method === "POST") return authorizePost(request, sql, base);
  }
  return json({ error: "not_found" }, 404);
}

async function oauthJson(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof OAuthError) {
      return json({ error: e.code, error_description: e.message }, e.status);
    }
    console.error(`[oauth] falha: ${e instanceof Error ? e.name : "erro"}`);
    return json({ error: "server_error" }, 500);
  }
}

async function sessionUser(request: Request, sql: Sql) {
  const token = (request.headers.get("cookie") ?? "")
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${SESSION_COOKIE}=`))
    ?.slice(SESSION_COOKIE.length + 1);
  if (!token) return null;
  const [u] = await sql<{ id: string; email: string }[]>`
    SELECT u.id, u.email FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.id = ${createHash("sha256").update(token).digest("hex")} AND s.expires_at > now()`;
  return u ?? null;
}

function backToClient(
  base: string,
  redirectUri: string,
  state: string | null,
  params: Record<string, string>,
) {
  const to = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) to.searchParams.set(k, v);
  if (state) to.searchParams.set("state", state);
  to.searchParams.set("iss", base);
  return redirect(to.toString());
}

async function authorizeGet(
  request: Request,
  sql: Sql,
  base: string,
): Promise<Response> {
  const url = new URL(request.url);
  const q = url.searchParams;
  const client = await findClient(sql, q.get("client_id") ?? "");
  const redirectUri = q.get("redirect_uri") ?? "";
  // Sem cliente e endereço confiáveis, nunca redireciona.
  if (
    !client ||
    !isAllowedRedirect(redirectUri) ||
    !client.redirect_uris.includes(redirectUri)
  ) {
    return html(
      errorPage(
        "Pedido inválido ou antigo. Permita uma nova conexão em Minha conta, remova o conector no Claude e adicione de novo.",
      ),
      400,
    );
  }
  const state = q.get("state");
  // eslint-disable-next-line no-control-regex
  if (state && (state.length > 1000 || /[\u0000-\u001f]/.test(state)))
    return html(errorPage("Pedido inválido."), 400);
  const error = (code: string) =>
    backToClient(base, redirectUri, state, { error: code });
  if (q.get("response_type") !== "code")
    return error("unsupported_response_type");
  if (
    q.get("code_challenge_method") !== "S256" ||
    !isValidChallenge(q.get("code_challenge"))
  ) {
    return error("invalid_request");
  }
  if (!isOurResource(q.get("resource"), `${base}/mcp`))
    return error("invalid_target");

  const user = await sessionUser(request, sql);
  if (!user)
    return redirect(
      `/login?redirect=${encodeURIComponent(url.pathname + url.search)}`,
    );
  if (user.id !== (await ownerId(sql))) {
    return html(
      errorPage("Só o dono do Meu Acessor pode autorizar um conector."),
      403,
    );
  }
  const { id, csrf } = await createAuthRequest(sql, {
    userId: user.id,
    clientId: client.id,
    redirectUri,
    state,
    challenge: q.get("code_challenge")!,
  });
  return html(
    consentPage({
      clientName: client.name,
      redirectUri,
      email: user.email,
      requestId: id,
      csrf,
    }),
  );
}

async function authorizePost(
  request: Request,
  sql: Sql,
  base: string,
): Promise<Response> {
  const origin = request.headers.get("origin");
  if (origin !== base) return html(errorPage("Origem não permitida."), 403);
  const user = await sessionUser(request, sql);
  if (!user)
    return html(
      errorPage(
        "Sua sessão terminou. Entre no app e conecte de novo pelo Claude.",
      ),
      401,
    );
  const raw = await readBody(request, 8_000);
  if (raw === null) return html(errorPage("Pedido grande demais."), 413);
  const f = new URLSearchParams(raw);
  const approve = f.get("decision") === "approve";
  if (approve) {
    const gate = limiter.take(`consent:${user.id}`, 5, 15 * MIN);
    if (!gate.ok)
      return html(errorPage("Muitas tentativas. Espere 15 minutos."), 429);
  }
  const requestId = f.get("request_id") ?? "";
  const csrf = f.get("csrf") ?? "";
  const d = await decideConsent(sql, {
    requestId,
    csrf,
    userId: user.id,
    password: f.get("password") ?? "",
    approve,
  });
  if (d.result === "expired") {
    return html(
      errorPage(
        "Este pedido venceu. Volte ao Claude e clique em conectar de novo.",
      ),
      400,
    );
  }
  if (d.result === "wrong_password") {
    const [r] = await sql`
      SELECT a.redirect_uri, c.name FROM mcp_auth_requests a JOIN mcp_clients c ON c.id = a.client_id
      WHERE a.id_hash = ${createHash("sha256").update(requestId).digest("hex")}`;
    if (!r) return html(errorPage("Este pedido venceu."), 400);
    return html(
      consentPage({
        clientName: r.name,
        redirectUri: r.redirect_uri,
        email: user.email,
        requestId,
        csrf,
        error: "Senha incorreta.",
      }),
      401,
    );
  }
  return backToClient(
    base,
    d.redirectUri,
    d.state,
    d.result === "approved" ? { code: d.code } : { error: "access_denied" },
  );
}

async function mcp(
  request: Request,
  sql: Sql,
  base: string,
  ip: string,
): Promise<Response> {
  // Pedido de navegador de outro site é recusado (DNS rebinding). Sem Origin = servidor a servidor.
  const origin = request.headers.get("origin");
  if (
    origin &&
    ![base, "https://claude.ai", "https://claude.com"].includes(origin)
  ) {
    console.warn(`[mcp] Origin recusado: ${origin.slice(0, 80)}`);
    return json(
      {
        jsonrpc: "2.0",
        error: { code: -32600, message: "Origin not allowed" },
      },
      403,
    );
  }
  const auth = request.headers.get("authorization") ?? "";
  const token = /^Bearer (\S+)$/i.exec(auth)?.[1];
  const who = token ? await checkAccessToken(sql, token) : null;
  if (!who) {
    // Só conta as recusas: o endereço de saída do Claude é compartilhado.
    const gate = limiter.take(`anon:${ip}`, 120, MIN);
    if (!gate.ok) return tooMany(gate.retryAfter);
    const challenge = `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp", scope="${SCOPE}"`;
    return json({ error: "unauthorized" }, 401, {
      "WWW-Authenticate": token
        ? `${challenge}, error="invalid_token"`
        : challenge,
    });
  }
  if (request.method !== "POST") return json(null, 405, { Allow: "POST" });

  const log = (
    action: string,
    outcome: "ok" | "error" | "limited",
    ms: number,
  ) =>
    sql`
    INSERT INTO mcp_calls (user_id, grant_id, action, outcome, duration_ms)
    VALUES (${who.userId}, ${who.grantId}, ${action}, ${outcome}, ${ms})`.catch(
      () => {
        console.error("[mcp] não registrou a chamada");
      },
    );

  for (const [window, max] of [
    [MIN, 60],
    [1440 * MIN, 1500],
  ] as const) {
    const gate = limiter.take(`mcp:${window}:${who.userId}`, max, window);
    if (!gate.ok) {
      // Um registro por minuto basta para o dono ver que bateu no limite.
      if (limiter.take(`mcplog:${who.userId}`, 1, MIN).ok)
        await log("limite de uso", "limited", 0);
      return tooMany(gate.retryAfter);
    }
  }
  const raw = await readBody(request, 64_000);
  if (raw === null) return json({ error: "payload_too_large" }, 413);
  let message: unknown;
  try {
    message = JSON.parse(raw);
  } catch {
    return json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error" },
      },
      400,
    );
  }
  const started = Date.now();
  const res = await handleRpc(sql, who, request.headers, message, {
    allowWrite: () => limiter.take(`write:${who.userId}`, 20, 10 * MIN).ok,
  });
  if (res.action) {
    await log(res.action, res.ok ? "ok" : "error", Date.now() - started);
    if (limiter.take("prune", 1, 1440 * MIN).ok) {
      await sql`DELETE FROM mcp_calls WHERE created_at < now() - interval '90 days'`.catch(
        () => {},
      );
    }
  }
  return json(res.body, res.status);
}
