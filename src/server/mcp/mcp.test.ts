/**
 * OAuth, MCP e ferramentas contra um PostgreSQL de verdade. Só roda com TEST_DATABASE_URL
 * apontando para um banco descartável e já migrado (o teste apaga os usuários).
 */
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { todayLocal } from "@/core/budget/time";
import { db } from "../db.server";
import { refreshBudget, listOpenNotices } from "../budget-notices.server";
import { attemptLogin, loginLimiter } from "../login.server";
import { handleMcpHttp, limiter } from "./http.server";
import { openRegistration, passwordLimiter, revokeAll } from "./oauth.server";

const url = process.env.TEST_DATABASE_URL;
const BASE = "https://app.example";
const CALLBACK = "https://claude.ai/api/mcp/auth_callback";
const PASSWORD = "senha-de-teste-123";

describe.skipIf(!url)("conector MCP (com banco)", () => {
  let sql: ReturnType<typeof db>;
  let userId: string;
  let accountId: string;
  let cookie: string;

  const call = (path: string, init: RequestInit = {}) =>
    handleMcpHttp(new Request(BASE + path, init), sql);
  const form = (
    path: string,
    data: Record<string, string>,
    headers: Record<string, string> = {},
  ) =>
    call(path, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        ...headers,
      },
      body: new URLSearchParams(data).toString(),
    });

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.APP_URL = BASE;
    sql = db();
  });
  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    limiter.reset();
    loginLimiter.reset();
    passwordLimiter.reset();
    await sql`DELETE FROM users`;
    await sql`DELETE FROM mcp_clients`;
    const { hashPassword } = await import("../auth.server");
    const [u] = await sql`
      INSERT INTO users (email, password_hash) VALUES ('dono@example.com', ${await hashPassword(PASSWORD)}) RETURNING id`;
    userId = u.id;
    const token = "sessao-teste";
    await sql`INSERT INTO sessions (id, user_id, expires_at)
      VALUES (${createHash("sha256").update(token).digest("hex")}, ${userId}, now() + interval '1 day')`;
    cookie = `acessor_session=${token}`;
    const [a] = await sql`
      INSERT INTO fin_accounts (user_id, kind, name, number, origin, balance)
      VALUES (${userId}, 'bank', 'Conta Teste', '998877-6', 'manual', 1000) RETURNING id`;
    accountId = a.id;
    await sql`INSERT INTO mcp_registration (user_id, open_until) VALUES (${userId}, now() + interval '10 minutes')`;
  });

  const register = async (uris = [CALLBACK]) =>
    call("/oauth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: "Claude", redirect_uris: uris }),
    });

  async function consent(
    opts: { password?: string; origin?: string; client?: string } = {},
  ) {
    const clientId =
      opts.client ?? ((await (await register()).json()) as any).client_id;
    const verifier = randomBytes(32).toString("base64url");
    const q = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: CALLBACK,
      state: "xyz",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      resource: `${BASE}/mcp`,
    });
    const page = await call(`/oauth/authorize?${q}`, { headers: { cookie } });
    const body = await page.text();
    const field = (n: string) =>
      new RegExp(`name="${n}" value="([^"]+)"`).exec(body)![1];
    const data = {
      request_id: field("request_id"),
      csrf: field("csrf"),
      password: opts.password ?? PASSWORD,
      decision: "approve",
    };
    const res = await form("/oauth/authorize", data, {
      cookie,
      origin: opts.origin ?? BASE,
    });
    const location = res.headers.get("location");
    return {
      clientId,
      verifier,
      res,
      data,
      code: location ? new URL(location).searchParams.get("code")! : "",
      location,
    };
  }

  const exchange = (
    c: { clientId: string; code: string; verifier: string },
    extra: Record<string, string> = {},
  ) =>
    form("/oauth/token", {
      grant_type: "authorization_code",
      client_id: c.clientId,
      code: c.code,
      code_verifier: c.verifier,
      redirect_uri: CALLBACK,
      ...extra,
    });

  async function connect() {
    const c = await consent();
    const t = (await (await exchange(c)).json()) as any;
    return {
      ...c,
      access: t.access_token as string,
      refresh: t.refresh_token as string,
    };
  }

  const rpc = (
    token: string,
    method: string,
    params: unknown = {},
    headers: Record<string, string> = {},
  ) =>
    call("/mcp", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        ...headers,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });

  async function tool(token: string, name: string, args: unknown = {}) {
    const body = (await (
      await rpc(token, "tools/call", { name, arguments: args })
    ).json()) as any;
    const text = body.result.content[0].text as string;
    return {
      error: body.result.isError as boolean,
      text,
      data: body.result.isError ? null : JSON.parse(text),
    };
  }

  it("descoberta e 401", async () => {
    const res = await rpc("nada", "tools/list");
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain(
      `resource_metadata="${BASE}/.well-known/oauth-protected-resource/mcp"`,
    );
    const prm = (await (
      await call("/.well-known/oauth-protected-resource/mcp")
    ).json()) as any;
    expect(prm.resource).toBe(`${BASE}/mcp`);
    const as = (await (
      await call("/.well-known/oauth-authorization-server")
    ).json()) as any;
    expect(as.issuer).toBe(prm.authorization_servers[0]);
    expect(as.code_challenge_methods_supported).toEqual(["S256"]);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("registro recusa outro endereço e tem limite", async () => {
    expect((await register(["https://evil.example/cb"])).status).toBe(400);
    expect(
      (await register([CALLBACK, "http://localhost/callback"])).status,
    ).toBe(400);
    const codes = [];
    for (let i = 0; i < 12; i++) codes.push((await register()).status);
    expect(codes).toContain(429);
  });

  it("registro só na janela aberta pelo dono com a senha", async () => {
    await sql`DELETE FROM mcp_registration`;
    for (let i = 0; i < 30; i++) expect((await register()).status).toBe(403);
    expect((await openRegistration(sql, userId, "errada")).ok).toBe(false);
    expect((await register()).status).toBe(403);
    expect((await openRegistration(sql, userId, PASSWORD)).ok).toBe(true);
    // As recusas de fora não gastaram o limite.
    expect((await register()).status).toBe(201);
    await sql`UPDATE mcp_registration SET open_until = now() - interval '1 second'`;
    expect((await register()).status).toBe(403);
    await openRegistration(sql, userId, PASSWORD);
    await revokeAll(sql, userId);
    expect((await register()).status).toBe(403);
  });

  it("client_id e state com byte NUL não viram erro 500", async () => {
    const token = await form("/oauth/token", {
      grant_type: "refresh_token",
      client_id: "a\u0000b",
    });
    expect(token.status).toBe(401);
    const page = await call(
      `/oauth/authorize?client_id=%00&redirect_uri=${encodeURIComponent(CALLBACK)}`,
    );
    expect(page.status).toBe(400);
    const { client_id } = (await (await register()).json()) as any;
    const state = await call(
      `/oauth/authorize?client_id=${client_id}&redirect_uri=${encodeURIComponent(CALLBACK)}&state=%00`,
      { headers: { cookie } },
    );
    expect(state.status).toBe(400);
  });

  it("login: limite por IP e email, aparelho conhecido não fica preso", async () => {
    const login = (
      password: string,
      ip: string,
      deviceToken: string | null = null,
    ) =>
      attemptLogin(sql, {
        email: "dono@example.com",
        password,
        ip,
        deviceToken,
      });
    const first = await login(PASSWORD, "1.1.1.1");
    expect(first.ok).toBe(true);
    const device = first.ok ? first.deviceToken : "";
    const attack = await Promise.all(
      Array.from({ length: 15 }, () => login("errada", "6.6.6.6")),
    );
    expect(
      attack.filter((r) => !r.ok && r.error.startsWith("Muitas")),
    ).toHaveLength(5);
    expect((await login(PASSWORD, "6.6.6.6")).ok).toBe(false);
    expect((await login(PASSWORD, "2.2.2.2")).ok).toBe(false); // email em espera curta
    expect((await login(PASSWORD, "2.2.2.2", "inventado")).ok).toBe(false);
    expect((await login(PASSWORD, "6.6.6.6", device)).ok).toBe(true);
  });

  it("redefinir a senha pelo script corta o acesso do Claude", async () => {
    const a = await connect();
    execFileSync("node", ["scripts/create-user.mjs", "dono@example.com"], {
      env: {
        ...process.env,
        DATABASE_URL: url,
        ACESSOR_PASSWORD: "outra-senha-123",
      },
    });
    expect((await rpc(a.access, "tools/list")).status).toBe(401);
    const r = await form("/oauth/token", {
      grant_type: "refresh_token",
      client_id: a.clientId,
      refresh_token: a.refresh,
    });
    expect(r.status).toBe(400);
    expect((await register()).status).toBe(403);
  });

  it("refresh simultâneo não derruba; o gêmeo reaparecendo derruba", async () => {
    const a = await connect();
    const refresh = (token: string) =>
      form("/oauth/token", {
        grant_type: "refresh_token",
        client_id: a.clientId,
        refresh_token: token,
      });
    const twins = await Promise.all([refresh(a.refresh), refresh(a.refresh)]);
    expect(twins.map((r) => r.status)).toEqual([200, 200]);
    const [x, y] = (await Promise.all(twins.map((r) => r.json()))) as any[];
    expect((await rpc(x.access_token, "tools/list")).status).toBe(200);
    expect((await rpc(y.access_token, "tools/list")).status).toBe(200);
    const next = (await (await refresh(x.refresh_token)).json()) as any;
    expect((await refresh(y.refresh_token)).status).toBe(400);
    expect((await rpc(next.access_token, "tools/list")).status).toBe(401);
  });

  it("escritas iguais ao mesmo tempo não duplicam", async () => {
    const { access } = await connect();
    await tool(access, "resumo_do_mes");
    const args = { descricao: "Café", valor: 7, categoria: "Mercado" };
    await sql`
      INSERT INTO fin_categories (user_id, slug, label) VALUES (${userId}, 'mercado', 'Mercado')
      ON CONFLICT (user_id, slug) DO NOTHING`;
    const results = await Promise.all(
      Array.from({ length: 6 }, () => tool(access, "lancar_gasto", args)),
    );
    expect(results.map((r) => r.error)).toEqual(Array(6).fill(false));
    const day = todayLocal();
    await Promise.all(
      Array.from({ length: 4 }, () =>
        tool(access, "criar_lembrete", { titulo: "x", data: day }),
      ),
    );
    const [n] = await sql`
      SELECT (SELECT count(*)::int FROM fin_accounts WHERE name = 'Dinheiro') AS accounts,
             (SELECT count(*)::int FROM fin_entries) AS entries,
             (SELECT count(*)::int FROM fin_reminders) AS reminders`;
    expect(n).toMatchObject({ accounts: 1, entries: 1, reminders: 1 });
  });

  it("consentimento exige login, senha e mesma origem", async () => {
    const { client_id } = (await (await register()).json()) as any;
    const q = `client_id=${client_id}&redirect_uri=${encodeURIComponent(CALLBACK)}&response_type=code&code_challenge_method=S256&code_challenge=${"a".repeat(43)}`;
    const anon = await call(`/oauth/authorize?${q}`);
    expect(anon.headers.get("location")).toMatch(
      /^\/login\?redirect=%2Foauth%2Fauthorize/,
    );
    const evil = await call(
      `/oauth/authorize?${q.replace(encodeURIComponent(CALLBACK), "https%3A%2F%2Fevil.example")}`,
      {
        headers: { cookie },
      },
    );
    expect(evil.status).toBe(400);
    expect(evil.headers.get("location")).toBeNull();

    const wrong = await consent({ password: "errada", client: client_id });
    expect(wrong.res.status).toBe(401);
    expect(wrong.code).toBe("");
    const cross = await consent({
      origin: "https://evil.example",
      client: client_id,
    });
    expect(cross.res.status).toBe(403);
    const forged = await form(
      "/oauth/authorize",
      { ...cross.data, csrf: "forjado" },
      { cookie, origin: BASE },
    );
    expect(forged.status).toBe(400);
    const [n] = await sql`SELECT count(*)::int AS n FROM mcp_grants`;
    expect(n.n).toBe(0);

    const good = await consent({ client: client_id });
    const to = new URL(good.location!);
    expect(to.origin + to.pathname).toBe(CALLBACK);
    expect(to.searchParams.get("state")).toBe("xyz");
    expect(to.searchParams.get("iss")).toBe(BASE);
    // Pedido de uso único.
    expect(
      (await form("/oauth/authorize", good.data, { cookie, origin: BASE }))
        .status,
    ).toBe(400);
  });

  it("quem não é o dono não autoriza", async () => {
    const [u] =
      await sql`INSERT INTO users (email, password_hash) VALUES ('outro@example.com', 'x') RETURNING id`;
    await sql`INSERT INTO sessions (id, user_id, expires_at)
      VALUES (${createHash("sha256").update("outra").digest("hex")}, ${u.id}, now() + interval '1 day')`;
    const { client_id } = (await (await register()).json()) as any;
    const res = await call(
      `/oauth/authorize?client_id=${client_id}&redirect_uri=${encodeURIComponent(CALLBACK)}&response_type=code&code_challenge_method=S256&code_challenge=${"a".repeat(43)}`,
      { headers: { cookie: "acessor_session=outra" } },
    );
    expect(res.status).toBe(403);
  });

  it("código: PKCE errado, vencido e reutilizado", async () => {
    const c = await consent();
    expect((await exchange({ ...c, verifier: "z".repeat(43) })).status).toBe(
      400,
    );
    const first = (await (await exchange(c)).json()) as any;
    expect((await rpc(first.access_token, "tools/list")).status).toBe(200);
    const again = await exchange(c);
    expect(((await again.json()) as any).error).toBe("invalid_grant");
    // Reuso derruba o que saiu do código.
    expect((await rpc(first.access_token, "tools/list")).status).toBe(401);

    const late = await consent();
    await sql`UPDATE mcp_codes SET expires_at = now() - interval '1 second'`;
    expect((await exchange(late)).status).toBe(400);
  });

  it("refresh gira, o antigo derruba a conexão, e tokens vencem", async () => {
    const a = await connect();
    const refresh = (token: string) =>
      form("/oauth/token", {
        grant_type: "refresh_token",
        client_id: a.clientId,
        refresh_token: token,
      });
    const next = (await (await refresh(a.refresh)).json()) as any;
    expect(next.refresh_token).not.toBe(a.refresh);
    expect((await rpc(a.access, "tools/list")).status).toBe(401);
    expect((await rpc(next.access_token, "tools/list")).status).toBe(200);
    // Fora da tolerância, reapresentar o antigo é tratado como cópia.
    await sql`UPDATE mcp_tokens SET used_at = used_at - interval \'1 minute\' WHERE used_at IS NOT NULL`;
    expect((await refresh(a.refresh)).status).toBe(400);
    expect((await rpc(next.access_token, "tools/list")).status).toBe(401);
    expect((await refresh(next.refresh_token)).status).toBe(400);

    const b = await connect();
    await sql`UPDATE mcp_tokens SET expires_at = now() - interval '1 second'`;
    const res = await rpc(b.access, "tools/list");
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain("invalid_token");
    const [stored] =
      await sql`SELECT count(*)::int AS n FROM mcp_tokens WHERE token_hash IN (${b.access}, ${b.refresh})`;
    expect(stored.n).toBe(0); // só o hash fica no banco
  });

  it("cortar o acesso invalida tudo", async () => {
    const a = await connect();
    const pending = await consent();
    await revokeAll(sql, userId);
    expect((await rpc(a.access, "tools/list")).status).toBe(401);
    expect((await exchange(pending)).status).toBe(400);
    const r = await form("/oauth/token", {
      grant_type: "refresh_token",
      client_id: a.clientId,
      refresh_token: a.refresh,
    });
    expect(r.status).toBe(400);
  });

  it("MCP: duas versões, Origin, método e registro", async () => {
    const { access } = await connect();
    const init = (await (
      await rpc(access, "initialize", { protocolVersion: "2025-11-25" })
    ).json()) as any;
    expect(init.result.protocolVersion).toBe("2025-11-25");
    const note = await call("/mcp", {
      method: "POST",
      headers: { authorization: `Bearer ${access}` },
      body: JSON.stringify({
        jsonrpc: "2.0",
        method: "notifications/initialized",
      }),
    });
    expect(note.status).toBe(202);
    expect(
      (await rpc(access, "tools/list", {}, { origin: "https://evil.example" }))
        .status,
    ).toBe(403);
    expect(
      (await call("/mcp", { headers: { authorization: `Bearer ${access}` } }))
        .status,
    ).toBe(405);

    const _meta = {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientCapabilities": {},
    };
    const h = {
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": "server/discover",
    };
    const modern = (await (
      await rpc(access, "server/discover", { _meta }, h)
    ).json()) as any;
    expect(modern.result).toMatchObject({
      resultType: "complete",
      supportedVersions: ["2026-07-28"],
    });
    const mismatch = await rpc(access, "tools/list", { _meta }, h);
    expect(mismatch.status).toBe(400);
    expect(((await mismatch.json()) as any).error.code).toBe(-32020);

    const calls = await sql`SELECT action FROM mcp_calls ORDER BY id`;
    expect(calls.map((c) => c.action)).toEqual([
      "initialize",
      "server/discover",
    ]);
  });

  it("limite de uso por minuto", async () => {
    const { access } = await connect();
    let last = 200;
    for (let i = 0; i < 61; i++)
      last = (await rpc(access, "tools/list")).status;
    expect(last).toBe(429);
  });

  it("notinha: liga ao cartão sem somar de novo, espera o banco e trata dúvida", async () => {
    const { access } = await connect();
    await tool(access, "resumo_do_mes"); // cria as categorias
    const day = todayLocal();
    const [card] = await sql`
      INSERT INTO fin_accounts (user_id, kind, name, origin) VALUES (${userId}, 'card', 'Cartão Teste', 'pluggy') RETURNING id`;
    const buy = async (amount: number, description: string) =>
      (
        await sql`
        INSERT INTO fin_entries (user_id, account_id, date, description, amount, origin, reference_month)
        VALUES (${userId}, ${card.id}, ${day}, ${description}, ${-amount}, 'pluggy', ${day.slice(0, 7)}) RETURNING id`
      )[0].id as string;
    const note = (loja: string, total: number, extra: object = {}) =>
      tool(access, "registrar_nota", {
        loja,
        total,
        data: day,
        pagamento: "credito",
        ...extra,
      });

    const first = await buy(80, "PAD MODELO");
    const before = (await tool(access, "resumo_do_mes")).data.gasto;
    const args = {
      categoria: "Mercado",
      itens: [{ descricao: "Pão", quantidade: 2, valor: 80 }],
    };
    const both = await Promise.all([
      note("Padaria Modelo", 80, args),
      note("Padaria Modelo", 80, args),
    ]);
    expect(both.map((r) => r.data.situacao).sort()).toEqual([
      "ja_registrada",
      "ligada",
    ]);
    expect((await tool(access, "resumo_do_mes")).data.gasto).toBe(before);
    const [e] = await sql`SELECT category FROM fin_entries WHERE id = ${first}`;
    expect(e.category).toBe("mercado");

    // Ainda não chegou do banco: espera e liga depois da sincronização.
    expect((await note("Posto", 60)).data.situacao).toBe("esperando_o_banco");
    const late = await buy(60, "POSTO X");
    const { linkPendingReceipts } = await import("../receipts.server");
    expect(await linkPendingReceipts(sql, userId)).toBe(1);
    expect(
      (await sql`SELECT 1 FROM fin_receipts WHERE entry_id = ${late}`).length,
    ).toBe(1);

    // Dois iguais: pergunta. Duas notas disputando um lançamento: nenhuma liga sozinha.
    await buy(10, "LOJA A");
    const b = await buy(10, "LOJA B");
    const doubt = await note("Mercadinho", 10);
    expect(doubt.data.situacao).toBe("escolher_lancamento");
    expect(doubt.data.opcoes).toHaveLength(2);
    const link = { nota: doubt.data.nota, lancamento: b };
    expect((await tool(access, "vincular_nota", link)).error).toBe(false);
    expect(
      (await tool(access, "vincular_nota", { ...link, lancamento: late }))
        .error,
    ).toBe(true);
    await note("Um", 33);
    await note("Dois", 33);
    await buy(33, "QUALQUER");
    expect(await linkPendingReceipts(sql, userId)).toBe(0);
    expect(
      (await tool(access, "notas_pendentes")).data.notas.map(
        (n: any) => n.opcoes.length,
      ),
    ).toEqual([1, 1]);

    // Dinheiro vira lançamento; chave errada é recusada.
    const cash = await note("Feira", 12, {
      pagamento: "dinheiro",
      categoria: "Mercado",
    });
    expect(cash.data.situacao).toBe("lancada_em_dinheiro");
    expect(
      (await sql`SELECT amount FROM fin_entries WHERE origin = 'manual'`)[0]
        .amount,
    ).toBe(-12);
    expect((await note("X", 5, { chave: "1".repeat(44) })).error).toBe(true);
  });

  it("preenche a notinha pela foto, com a chave do QR code e a loja já conhecida", async () => {
    const { prepare } = await import("../receipt-read.server");
    const answer = JSON.stringify({
      loja: "Loja da Foto",
      data: "2026-01-10",
      total: 50,
      pagamento: "debito",
      chave: null,
      itens: [{ descricao: "Parafuso", quantidade: 2, valor: 50 }],
    });
    const photo = { qr: null, photo: "x" };
    expect(await prepare(sql, userId, photo, async () => answer)).toMatchObject({
      ok: true,
      key: null,
      merchant: "Loja da Foto",
      total: 50,
      payment: "debito",
    });
    // IA fora do ar: o dono ainda preenche à mão.
    const failed = await prepare(sql, userId, photo, async () => {
      throw new Error("fora");
    });
    expect(failed).toMatchObject({ ok: false, total: null });
    expect(failed.message).toContain("Não consegui ler a foto");
    // Só vira link se o QR code apontar para um site do governo.
    const qr = "https://golpe.example/nfce?p=123";
    expect(await prepare(sql, userId, { qr })).toMatchObject({
      ok: false,
      officialUrl: null,
    });
  });

  it("secretária: anota sem repetir, remarca, conclui e não traz de volta o descartado", async () => {
    const { access } = await connect();
    const today = todayLocal();
    const agenda = async () =>
      (await tool(access, "minha_agenda")).data.itens as any[];
    const msg = "11111111-1111-4111-8111-111111111111";
    const add = (itens: object[]) => tool(access, "anotar", { itens });

    const first = await add([
      { tipo: "compromisso", titulo: "Dentista", data: today, hora: "14:30" },
      {
        tipo: "recado",
        titulo: "Responder sobre a escala, CPF 123.456.789-09",
        pessoa: "Fulana",
        mensagem_whatsapp: msg,
      },
    ]);
    expect(first.error).toBe(false);
    const again = await add([
      { tipo: "compromisso", titulo: "dentista", data: today, hora: "14:30" },
      { tipo: "pendencia", titulo: "Outro texto", mensagem_whatsapp: msg },
    ]);
    expect(again.data.itens.map((i: any) => i.situacao)).toEqual([
      "já existia",
      "já existia",
    ]);

    let list = await agenda();
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ titulo: "Dentista", hora: "14:30", quando: "hoje" });
    expect(list[1]).toMatchObject({ origem: "whatsapp", area: "pessoal" });
    expect(JSON.stringify(list)).not.toContain("123.456");

    // Mesmo título de outra pessoa é outra anotação; dia que já passou é recusado.
    const calls = await add([
      { tipo: "recado", titulo: "Ligar de volta", pessoa: "Ana" },
      { tipo: "recado", titulo: "Ligar de volta", pessoa: "Bia" },
    ]);
    expect(calls.data.itens.map((i: any) => i.situacao)).toEqual(["anotado", "anotado"]);
    for (const i of calls.data.itens)
      await tool(access, "atualizar_anotacao", { ref: i.ref, situacao: "feito" });
    expect(
      (await add([{ tipo: "compromisso", titulo: "Ontem", data: "2020-01-01" }])).error,
    ).toBe(true);

    // O que o dono digita fica inteiro no app, mas sai mascarado para o Claude.
    const { addLifeItem, listLifeItems, updateLifeItem } = await import("../secretary.server");
    const phone = await addLifeItem(sql, userId, {
      kind: "pendencia",
      title: "Ligar 47 99999-1234",
      origin: "manual",
    });
    expect((await listLifeItems(sql, userId)).some((i) => i.title === "Ligar 47 99999-1234")).toBe(true);
    expect(JSON.stringify(await agenda())).not.toContain("99999");
    await updateLifeItem(sql, userId, phone.id, { status: "done" }, false);

    // Um item inválido não deixa nada pela metade.
    const bad = await add([
      { tipo: "pendencia", titulo: "Não pode ficar" },
      { tipo: "compromisso", titulo: "Sem data" },
    ]);
    expect(bad.error).toBe(true);
    expect(await agenda()).toHaveLength(2);

    const recado = list[1].ref;
    expect(
      (await tool(access, "atualizar_anotacao", { ref: recado, data: today, hora: "09:00" })).error,
    ).toBe(false);
    expect((await agenda())[0]).toMatchObject({ ref: recado, hora: "09:00" });
    // Tirar a data tira a hora; compromisso não pode ficar sem data.
    await tool(access, "atualizar_anotacao", { ref: recado, data: null });
    expect((await agenda()).find((i) => i.ref === recado)).toMatchObject({ data: null, hora: null });
    expect(
      (await tool(access, "atualizar_anotacao", { ref: list[0].ref, data: null })).error,
    ).toBe(true);

    await tool(access, "atualizar_anotacao", { ref: recado, situacao: "descartado" });
    await add([{ tipo: "recado", titulo: "De novo", mensagem_whatsapp: msg }]);
    list = await agenda();
    expect(list.map((i) => i.titulo)).toEqual(["Dentista"]);

    // Compromisso que passou sai da lista; anotação de outra pessoa não pode ser mexida.
    await sql`UPDATE life_items SET due_on = ${today}::date - 1 WHERE kind = 'compromisso'`;
    expect(await agenda()).toEqual([]);
    const [other] = await sql`
      INSERT INTO users (email, password_hash, created_at) VALUES ('outra@example.com', 'x', now() + interval '1 day') RETURNING id`;
    const [theirs] = await sql`
      INSERT INTO life_items (user_id, kind, title) VALUES (${other.id}, 'pendencia', 'Da outra') RETURNING id`;
    expect(
      (await tool(access, "atualizar_anotacao", { ref: theirs.id, situacao: "feito" })).error,
    ).toBe(true);
    expect(await agenda()).toEqual([]);
  });

  it("ferramentas: ler, escrever, sem vazar dados e sem executar pagamento", async () => {
    const { access } = await connect();
    const list = (await (await rpc(access, "tools/list")).json()) as any;
    const names = list.result.tools.map((t: any) => t.name) as string[];
    expect(names).toHaveLength(18);
    expect(names.filter((n) => /aprov|execut|transfer|^pagar/.test(n))).toEqual(
      [],
    );

    const today = todayLocal();
    const spent = await tool(access, "lancar_gasto", {
      descricao: "Feira",
      valor: 50,
      categoria: "mercado",
    });
    // Categorias são criadas no primeiro uso do app.
    if (spent.error) {
      await tool(access, "resumo_do_mes");
    }
    const ok = await tool(access, "lancar_gasto", {
      descricao: "Feira CPF 123.456.789-09",
      valor: 50,
      categoria: "Mercado",
    });
    expect(ok.error).toBe(false);
    expect(
      (
        await tool(access, "lancar_gasto", {
          descricao: "Feira CPF 123.456.789-09",
          valor: 50,
          categoria: "Mercado",
        })
      ).data.ja_lancado,
    ).toBe(true);

    const found = await tool(access, "buscar_lancamentos", { texto: "Feira" });
    expect(found.data.lancamentos).toHaveLength(1);
    expect(found.text).not.toContain("123.456");
    const ref = found.data.lancamentos[0].ref;
    expect(
      (await tool(access, "corrigir_categoria", { ref, categoria: "Lazer" }))
        .error,
    ).toBe(false);
    const cats = await tool(access, "gastos_por_categoria");
    expect(
      cats.data.categorias.find((c: any) => c.categoria === "Lazer").gasto,
    ).toBe(50);
    expect((await tool(access, "resumo_do_mes")).data.gasto).toBe(50);
    expect(
      (await tool(access, "quanto_posso_gastar")).data.disponivel_no_mes,
    ).toBeLessThan(8000);
    expect((await tool(access, "progresso_da_meta")).data.meta).toBe(4000);
    const saldos = await tool(access, "saldos");
    expect(saldos.text).not.toContain("998877");
    expect(
      saldos.data.contas.find((c: any) => c.conta === "Conta Teste").saldo,
    ).toBe(1000);

    const [rec] = await sql`
      INSERT INTO fin_recurring (user_id, description, amount, due_day, starts_on)
      VALUES (${userId}, 'Internet', 100, 28, '2020-01-01') RETURNING id`;
    const due = await tool(access, "contas_a_vencer", { dias: 45 });
    const bill = due.data.contas.find(
      (c: any) => c.ref === `recorrente:${rec.id}`,
    );
    expect(
      (
        await tool(access, "marcar_conta_paga", {
          ref: bill.ref,
          mes: bill.mes,
        })
      ).error,
    ).toBe(false);
    const after = await tool(access, "contas_a_vencer", { dias: 45 });
    expect(
      after.data.contas.filter(
        (c: any) => c.ref === bill.ref && c.mes === bill.mes,
      ),
    ).toEqual([]);

    expect(
      (
        await tool(access, "criar_lembrete", {
          titulo: "Renovar seguro",
          data: today,
        })
      ).error,
    ).toBe(false);
    await refreshBudget(sql, userId);
    const notices = await listOpenNotices(sql, userId);
    expect(
      notices.filter((n) => n.kind === "reminder").map((n) => n.title),
    ).toEqual(["Renovar seguro"]);

    const draft = await tool(access, "criar_rascunho_de_pagamento", {
      favorecido: "João",
      valor: 10,
      forma: "pix",
    });
    expect(draft.data.situacao).toContain("nada foi pago");
    const [d] = await sql`SELECT status FROM mcp_payment_drafts`;
    expect(d.status).toBe("draft");

    // Conta e lançamento de outro usuário não existem para o conector.
    expect(
      (
        await tool(access, "corrigir_categoria", {
          ref: accountId,
          categoria: "Lazer",
        })
      ).error,
    ).toBe(true);
    expect(
      (
        await tool(access, "lancar_gasto", {
          descricao: "x",
          valor: -1,
          categoria: "Mercado",
        })
      ).error,
    ).toBe(true);
    expect((await tool(access, "resumo_do_mes", { extra: 1 })).error).toBe(
      true,
    );
  });
});
