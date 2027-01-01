/**
 * Agenda e Drive com o Google simulado (fetch falso). Cifragem e montagem rodam sempre;
 * o resto só com TEST_DATABASE_URL (banco descartável e migrado: apaga os usuários).
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { todayLocal } from "@/core/budget/time";
import { routineEvents } from "@/core/google/events";
import { markBillPaid, markRecurringPaid } from "../bills.server";
import { db } from "../db.server";
import { cutAllAccess } from "../password.server";
import { googleTick } from "../scheduler.server";
import {
  decryptToken,
  disconnect,
  encryptToken,
  finishConnect,
  missingConfig,
  SCOPES,
  startConnect,
} from "./auth.server";
import { attachToBill, sniff } from "./attach.server";
import { eventId, syncGoogle } from "./sync.server";

const url = process.env.TEST_DATABASE_URL;

function env() {
  process.env.GOOGLE_CLIENT_ID = "cliente";
  process.env.GOOGLE_CLIENT_SECRET = "segredo";
  process.env.GOOGLE_TOKEN_KEY = "k".repeat(48);
  process.env.APP_URL = "https://app.example";
}

describe("cifragem e montagem", () => {
  beforeAll(env);

  it("cifra sem expor o token e só abre com a mesma chave e usuário", () => {
    const a = encryptToken("refresh-secreto", "u1");
    expect(a).not.toContain("refresh-secreto");
    expect(encryptToken("refresh-secreto", "u1")).not.toBe(a);
    expect(decryptToken(a, "u1")).toBe("refresh-secreto");
    expect(() => decryptToken(a, "u2")).toThrow();
    expect(() =>
      decryptToken(a.slice(0, -2) + (a.endsWith("AA") ? "BB" : "AA"), "u1"),
    ).toThrow();
    process.env.GOOGLE_TOKEN_KEY = "x".repeat(48);
    expect(() => decryptToken(a, "u1")).toThrow();
    env();
  });

  it("chave curta conta como não configurado", () => {
    process.env.GOOGLE_TOKEN_KEY = "curta";
    expect(missingConfig()).toEqual(["GOOGLE_TOKEN_KEY"]);
    env();
  });

  it("id de evento no alfabeto aceito e revisão no domingo", () => {
    expect(eventId("u", "weekly")).toMatch(/^[a-v0-9]{5,1024}$/);
    const [weekly, monthly] = routineEvents("2027-01-01"); // sexta
    expect(weekly.body.start.dateTime).toBe("2027-01-03T18:00:00");
    expect(monthly.body.start.date).toBe("2027-02-01");
  });

  it("reconhece o tipo pelo conteúdo", () => {
    expect(sniff(Buffer.from("%PDF-1.7"))?.ext).toBe("pdf");
    expect(sniff(Buffer.from("<html>"))).toBeNull();
  });
});

/** Google de mentira: guarda calendários, eventos e arquivos em memória. */
function fakeGoogle() {
  const state = {
    calendars: new Map<string, object>(),
    events: new Map<string, { summary: string; status: string }>(),
    files: new Map<
      string,
      { name?: string; mark?: string; parents?: string[] }
    >(),
    calls: [] as string[],
    revoked: false,
    broken: false,
    scope: SCOPES.join(" "),
  };
  let n = 0;
  const reply = (status: number, body?: unknown) =>
    new Response(body === undefined ? null : JSON.stringify(body), { status });

  const fetch = async (input: string | URL, init: RequestInit = {}) => {
    const u = new URL(input);
    const method = init.method ?? "GET";
    state.calls.push(`${method} ${u.host}${u.pathname}`);
    if (u.host === "oauth2.googleapis.com") {
      if (u.pathname === "/revoke") return reply(200, {});
      const form = init.body as URLSearchParams;
      if (form.get("grant_type") === "authorization_code")
        return reply(200, {
          refresh_token: "refresh-secreto",
          scope: state.scope,
        });
      return state.revoked
        ? reply(400, { error: "invalid_grant" })
        : reply(200, { access_token: "acesso" });
    }
    if (state.broken) return reply(500, {});
    const path = u.pathname;
    if (path.startsWith("/calendar/v3/calendars")) {
      const [, , , , calendarId, , id] = path.split("/");
      if (!calendarId) {
        const cal = `cal${++n}`;
        state.calendars.set(cal, {});
        return reply(200, { id: cal });
      }
      if (!state.calendars.has(calendarId)) return reply(404, {});
      if (path.endsWith("/events")) {
        const body = JSON.parse(init.body as string);
        if (state.events.has(body.id)) return reply(409, {});
        state.events.set(body.id, body);
        return reply(200, body);
      }
      if (!id) return reply(200, { id: calendarId });
      if (!state.events.has(id)) return reply(404, {});
      if (method === "DELETE") {
        state.events.delete(id);
        return reply(204);
      }
      state.events.set(id, JSON.parse(init.body as string));
      return reply(200, {});
    }
    // Drive
    if (u.searchParams.get("uploadType") === "multipart") {
      const meta = JSON.parse(
        /\r\n\r\n(\{.*?\})\r\n/s.exec(
          Buffer.from(init.body as Buffer).toString(),
        )![1],
      );
      if (method === "PATCH") return reply(200, { id: path.split("/").pop() });
      const id = `f${++n}`;
      state.files.set(id, {
        name: meta.name,
        mark: meta.appProperties.maKey,
        parents: meta.parents,
      });
      return reply(200, { id });
    }
    if (path === "/drive/v3/files" && method === "GET") {
      const mark = /value='([^']+)'/.exec(u.searchParams.get("q")!)![1];
      return reply(200, {
        files: [...state.files]
          .filter(([, f]) => f.mark === mark)
          .map(([id]) => ({ id })),
      });
    }
    if (path === "/drive/v3/files") {
      const meta = JSON.parse(init.body as string);
      const id = `f${++n}`;
      state.files.set(id, {
        name: meta.name,
        mark: meta.appProperties.maKey,
        parents: meta.parents,
      });
      return reply(200, { id });
    }
    const id = path.split("/").pop()!;
    return state.files.has(id) ? reply(200, { id }) : reply(404, {});
  };
  return { state, fetch };
}

describe.skipIf(!url)("Agenda e Drive (com banco)", () => {
  let sql: ReturnType<typeof db>;
  let userId: string;
  let billId: string;
  let recurringId: string;
  let google: ReturnType<typeof fakeGoogle>;
  const today = todayLocal();
  const month = today.slice(0, 7);

  beforeAll(() => {
    process.env.DATABASE_URL = url;
    env();
    sql = db();
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    delete process.env.GOOGLE_CLIENT_ID;
    await sql?.end();
  });
  beforeEach(async () => {
    env();
    google = fakeGoogle();
    vi.stubGlobal("fetch", google.fetch);
    await sql`DELETE FROM users`;
    const [u] = await sql`
      INSERT INTO users (email, password_hash) VALUES ('dono@example.com', 'x') RETURNING id`;
    userId = u.id;
    const [card] = await sql`
      INSERT INTO fin_accounts (user_id, kind, name, origin, closing_day, default_entity)
      VALUES (${userId}, 'card', 'Cartão Teste', 'manual', 20, 'pessoal') RETURNING id`;
    const [bill] = await sql`
      INSERT INTO fin_bills (user_id, account_id, due_date, total, reference_month)
      VALUES (${userId}, ${card.id}, ${month + "-28"}, 500, ${month}) RETURNING id`;
    billId = bill.id;
    const [r] = await sql`
      INSERT INTO fin_recurring (user_id, description, amount, due_day, category, entity, payment_method, starts_on)
      VALUES (${userId}, 'Aluguel', 2000, 5, 'moradia', 'pessoal', 'pix', '2020-01-01') RETURNING id`;
    recurringId = r.id;
  });

  async function connect() {
    const { state } = await startConnect(sql, userId);
    return finishConnect(sql, { userId, code: "c", state, cookieState: state });
  }
  const connection = async () =>
    (await sql`SELECT * FROM google_connections WHERE user_id = ${userId}`)[0];
  const summaries = () =>
    [...google.state.events.values()].map((e) => e.summary).sort();
  const idle = () =>
    vi.waitFor(async () => {
      const c = await connection();
      expect(c.sync_started_at).toBeNull();
      expect(c.sync_pending).toBe(false);
    });

  it("pede só os dois escopos, com state de uso único preso ao cookie e ao usuário", async () => {
    const { url: authUrl, state } = await startConnect(sql, userId);
    const q = new URL(authUrl).searchParams;
    expect(q.get("scope")).toBe(SCOPES.join(" "));
    expect(q.get("redirect_uri")).toBe(
      "https://app.example/auth/google/agenda",
    );
    const input = { userId, code: "c", state, cookieState: state };
    expect(await finishConnect(sql, { ...input, cookieState: "outro" })).toBe(
      "expired",
    );
    expect(
      await finishConnect(sql, { ...input, userId: crypto.randomUUID() }),
    ).toBe("expired");
    expect(await finishConnect(sql, input)).toBe("ok");
    expect(await finishConnect(sql, input)).toBe("expired");
    const row = await connection();
    expect(JSON.stringify(row)).not.toContain("refresh-secreto");
    expect(decryptToken(row.refresh_token_enc, userId)).toBe("refresh-secreto");
  });

  it("permissão desmarcada não conecta e é revogada", async () => {
    google.state.scope = SCOPES[0];
    expect(await connect()).toBe("scopes");
    expect(await connection()).toBeUndefined();
    expect(google.state.calls).toContain("POST oauth2.googleapis.com/revoke");
  });

  it("sincroniza duas vezes sem duplicar, mesmo perdendo o mapa", async () => {
    await connect();
    expect(await syncGoogle(sql, userId)).toBe("ok");
    const first = summaries();
    expect(first.some((s) => s.startsWith("Pagar: Aluguel"))).toBe(true);
    expect(
      first.some((s) => s.startsWith("Fecha a fatura: Cartão Teste")),
    ).toBe(true);
    google.state.calls = [];
    expect(await syncGoogle(sql, userId)).toBe("ok");
    expect(
      google.state.calls.filter((c) => /^(POST|PUT|DELETE) www/.test(c)),
    ).toEqual([]);
    await sql`DELETE FROM google_items`;
    expect(await syncGoogle(sql, userId)).toBe("ok");
    expect(summaries()).toEqual(first);
    expect(google.state.calendars.size).toBe(1);
    expect(google.state.calls.join()).not.toContain("permissions");
  });

  it("conta paga atualiza o mesmo evento", async () => {
    await connect();
    await syncGoogle(sql, userId);
    const total = google.state.events.size;
    await markRecurringPaid(sql, userId, {
      recurring_id: recurringId,
      month,
      paid: true,
    });
    await markBillPaid(sql, userId, billId, true);
    await vi.waitFor(() => {
      expect(summaries().some((s) => s.startsWith("Pago: Aluguel"))).toBe(true);
      expect(summaries().some((s) => s.startsWith("Pago: Fatura"))).toBe(true);
    });
    await idle();
    expect(google.state.events.size).toBe(total);
  });

  it("recorrente desativado sai do calendário", async () => {
    await connect();
    await syncGoogle(sql, userId);
    await sql`UPDATE fin_recurring SET active = false WHERE id = ${recurringId}`;
    await syncGoogle(sql, userId);
    expect(summaries().some((s) => s.includes("Aluguel"))).toBe(false);
  });

  it("token revogado apaga o token e vira um aviso só", async () => {
    await connect();
    google.state.revoked = true;
    expect(await syncGoogle(sql, userId)).toBe("revoked");
    expect(await syncGoogle(sql, userId)).toBe("off");
    const row = await connection();
    expect(row.status).toBe("revoked");
    expect(row.refresh_token_enc).toBeNull();
    const notices =
      await sql`SELECT kind FROM fin_notices WHERE resolved_at IS NULL AND kind = 'google_failed'`;
    expect(notices).toHaveLength(1);
    google.state.revoked = false;
    await connect();
    expect(
      await sql`SELECT 1 FROM fin_notices WHERE resolved_at IS NULL AND kind = 'google_failed'`,
    ).toHaveLength(0);
  });

  it("agendador avisa só na terceira falha e não repete no dia", async () => {
    await connect();
    await sql`INSERT INTO fin_budget_settings (user_id, sync_hour) VALUES (${userId}, 0)
      ON CONFLICT (user_id) DO UPDATE SET sync_hour = 0`;
    google.state.broken = true;
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const count = async () =>
      (await sql`SELECT 1 FROM fin_notices WHERE kind = 'google_failed'`)
        .length;
    for (const expected of [0, 0, 1, 1]) {
      await googleTick(sql);
      expect(await count()).toBe(expected);
      await sql`UPDATE fin_job_runs SET started_at = now() - interval '2 hours'`;
    }
    expect(errors.mock.calls.join()).not.toMatch(/refresh-secreto|acesso/);
    errors.mockRestore();
  });

  it("desconectar revoga, apaga o token e reconectar reaproveita o calendário", async () => {
    await connect();
    await syncGoogle(sql, userId);
    expect(await disconnect(sql, userId)).toEqual({ revoked: true });
    expect((await connection()).refresh_token_enc).toBeNull();
    expect(google.state.calls).toContain("POST oauth2.googleapis.com/revoke");
    await connect();
    await syncGoogle(sql, userId);
    expect(google.state.calendars.size).toBe(1);
  });

  it("anexo vai para Meu Acessor/ano/mês sem duplicar", async () => {
    await connect();
    const input = {
      kind: "fatura" as const,
      ref_id: billId,
      month,
      bytes: Buffer.from(
        "%PDF-1.4 " + createHash("sha256").update("a").digest("hex"),
      ),
    };
    expect(await attachToBill(sql, userId, input)).toMatchObject({ ok: true });
    expect(await attachToBill(sql, userId, input)).toMatchObject({ ok: true });
    const files = [...google.state.files.values()];
    expect(files.map((f) => f.name)).toEqual([
      "Meu Acessor",
      month.slice(0, 4),
      month.slice(5),
      expect.stringMatching(/^Boleto - Fatura Cartão Teste/),
    ]);
    expect(
      await attachToBill(sql, userId, {
        ...input,
        bytes: Buffer.from("texto"),
      }),
    ).toMatchObject({
      ok: false,
    });
  });

  it("anexos simultâneos não duplicam pastas nem arquivos", async () => {
    await connect();
    const send = (text: string) =>
      attachToBill(sql, userId, {
        kind: "fatura",
        ref_id: billId,
        month,
        bytes: Buffer.from(`%PDF-1.4 ${text}`),
      });
    const results = await Promise.all([send("a"), send("b"), send("a")]);
    expect(results.every((r) => r.ok)).toBe(true);
    const names = [...google.state.files.values()].map((f) => f.name);
    expect(names.filter((n) => n === "Meu Acessor")).toHaveLength(1);
    expect(names).toHaveLength(5); // 3 pastas + 2 arquivos diferentes
  });

  async function expectCut(state: string) {
    const row = await connection();
    expect(row.status).toBe("disconnected");
    expect(row.refresh_token_enc).toBeNull();
    expect(await sql`SELECT 1 FROM google_oauth_states`).toHaveLength(0);
    // Autorização começada antes da troca não termina depois.
    expect(
      await finishConnect(sql, {
        userId,
        code: "c",
        state,
        cookieState: state,
      }),
    ).toBe("expired");
  }

  it("trocar a senha no app revoga e apaga o token e os pedidos pendentes", async () => {
    await connect();
    const { state } = await startConnect(sql, userId);
    google.state.calls = [];
    await cutAllAccess(sql, userId);
    expect(google.state.calls).toContain("POST oauth2.googleapis.com/revoke");
    await expectCut(state);
  });

  it("apaga o token mesmo com o Google fora do ar", async () => {
    await connect();
    vi.stubGlobal("fetch", async () => {
      throw new Error("sem rede");
    });
    await cutAllAccess(sql, userId);
    expect((await connection()).refresh_token_enc).toBeNull();
  });

  it("create-user.mjs desconecta só com o que a imagem de produção leva", async () => {
    await connect();
    const { state } = await startConnect(sql, userId);
    // Como no Dockerfile: scripts/ + node_modules/postgres, sem src nem build.
    const dir = mkdtempSync(join(tmpdir(), "imagem-"));
    try {
      cpSync("scripts", join(dir, "scripts"), { recursive: true });
      mkdirSync(join(dir, "node_modules"));
      cpSync(
        realpathSync("node_modules/postgres"),
        join(dir, "node_modules/postgres"),
        {
          recursive: true,
        },
      );
      const stub = `globalThis.fetch = async (u, i) => {
        console.log("FETCH", String(u), i.body.get("token") === "refresh-secreto");
        return new Response("{}");
      };`;
      const out = execFileSync(
        process.execPath,
        [
          "--import",
          `data:text/javascript,${encodeURIComponent(stub)}`,
          "scripts/create-user.mjs",
          "dono@example.com",
        ],
        {
          cwd: dir,
          encoding: "utf8",
          env: {
            PATH: process.env.PATH,
            DATABASE_URL: url,
            ACESSOR_PASSWORD: "outra-senha-123",
            GOOGLE_TOKEN_KEY: process.env.GOOGLE_TOKEN_KEY,
          },
        },
      );
      expect(out).toContain("FETCH https://oauth2.googleapis.com/revoke true");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    await expectCut(state);
  });
});
