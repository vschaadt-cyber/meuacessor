import { describe, expect, it } from "vitest";
import { createLimiter } from "../mcp/ratelimit";
import {
  clientIpFrom,
  EMAIL_WINDOW_MS,
  IP_WINDOW_MS,
  reserveLogin,
} from "./login-guard";

const email = "dono@example.com";

describe("limite de login", () => {
  it("usa só o último X-Forwarded-For", () => {
    expect(clientIpFrom("1.1.1.1, 2.2.2.2, 9.9.9.9")).toBe("9.9.9.9");
    expect(clientIpFrom(null)).toBe("local");
  });

  it("bloqueia o IP, sem prender o dono por mais de 2 minutos", () => {
    let t = 0;
    const l = createLimiter(() => t);
    const attempt = (ip: string, device: string | null = null) =>
      reserveLogin(l, { ip, email, device });
    for (let i = 0; i < 10; i++) expect(attempt("6.6.6.6").ok).toBe(true);
    const blocked = attempt("6.6.6.6");
    expect(blocked.ok).toBe(false);
    // O email lotou: quem nunca entrou espera, no máximo, a janela curta.
    const owner = attempt("1.1.1.1");
    expect(owner).toEqual({ ok: false, retryAfter: EMAIL_WINDOW_MS / 1000 });
    // Aparelho conhecido não é afetado.
    expect(attempt("6.6.6.6", "abc").ok).toBe(true);
    t = EMAIL_WINDOW_MS + 1;
    expect(attempt("1.1.1.1").ok).toBe(true);
    expect(attempt("6.6.6.6").ok).toBe(false); // o IP atacante continua preso
    t = IP_WINDOW_MS + 1;
    expect(attempt("6.6.6.6").ok).toBe(true);
  });

  it("acerto não conta", () => {
    const l = createLimiter(() => 0);
    for (let i = 0; i < 50; i++) {
      const r = reserveLogin(l, { ip: "1.1.1.1", email, device: null });
      expect(r.ok).toBe(true);
      if (r.ok) r.success();
    }
  });
});
