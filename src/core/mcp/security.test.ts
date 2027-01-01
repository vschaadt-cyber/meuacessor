import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createLimiter } from "./ratelimit";
import { cleanText } from "./sanitize";
import {
  isAllowedRedirect,
  isOurResource,
  isValidChallenge,
  verifyPkce,
} from "./security";

const verifier = "a".repeat(20) + "B-._~9".repeat(5);
const challenge = createHash("sha256").update(verifier).digest("base64url");

describe("PKCE S256", () => {
  it("aceita só o verifier certo", () => {
    expect(isValidChallenge(challenge)).toBe(true);
    expect(verifyPkce(verifier, challenge)).toBe(true);
    expect(verifyPkce(verifier + "x", challenge)).toBe(false);
    expect(verifyPkce(challenge, challenge)).toBe(false); // "plain" não vale
    expect(verifyPkce("curto", challenge)).toBe(false);
    expect(verifyPkce(undefined, challenge)).toBe(false);
  });
});

describe("endereço de retorno", () => {
  it("é só o do Claude, exato", () => {
    expect(isAllowedRedirect("https://claude.ai/api/mcp/auth_callback")).toBe(
      true,
    );
    for (const bad of [
      "https://claude.ai/api/mcp/auth_callback/",
      "https://claude.ai/api/mcp/auth_callback?x=1",
      "https://claude.ai.evil.com/api/mcp/auth_callback",
      "http://claude.ai/api/mcp/auth_callback",
      "http://localhost:3118/callback",
      "",
      null,
    ]) {
      expect(isAllowedRedirect(bad)).toBe(false);
    }
  });
  it("confere o resource", () => {
    const ours = "https://app.example/mcp";
    expect(isOurResource(null, ours)).toBe(true);
    expect(isOurResource("https://APP.example/mcp/", ours)).toBe(true);
    expect(isOurResource("https://app.example/outro", ours)).toBe(false);
    expect(isOurResource("https://evil.example/mcp", ours)).toBe(false);
    expect(isOurResource("lixo", ours)).toBe(false);
  });
});

describe("limite de uso", () => {
  it("bloqueia e libera depois da janela", () => {
    let t = 0;
    const l = createLimiter(() => t);
    expect(l.take("a", 2, 1000).ok).toBe(true);
    expect(l.take("a", 2, 1000).ok).toBe(true);
    expect(l.take("a", 2, 1000)).toEqual({ ok: false, retryAfter: 1 });
    expect(l.take("b", 2, 1000).ok).toBe(true);
    t = 1001;
    expect(l.take("a", 2, 1000).ok).toBe(true);
  });
});

describe("texto que sai para o Claude", () => {
  it("tira documentos, contas, chaves e invisíveis", () => {
    const out = cleanText(
      "PIX 123.456.789-09 ***.456.789-** 12.345.678/0001-90 a@b.com cc 12345-6 fone 47 99999-8888\u202e\n123e4567-e89b-12d3-a456-426614174000",
      300,
    );
    expect(out).not.toMatch(/\d{5}|@|\u202e|\n|456\.789|426614174000/);
    expect(cleanText("Mercado 2/10 R$ 35,90")).toBe("Mercado 2/10 R$ 35,90");
    expect(cleanText("x".repeat(500))).toHaveLength(120);
  });
  it("mascara hex longo e agência/conta curtas", () => {
    for (const [input, leak] of [
      ["id 0123456789abcdef0123456789ABCDEF fim", "abcdef"],
      ["TED ag 0001 cc 1234-5", "0001"],
      ["Agência: 123 Conta: 4567", "4567"],
      ["AG.3021 C/C 998-X", "998"],
      ["agencia nº 45 poupança 77", "77"],
      ["transf 4321-0", "4321"],
    ]) {
      expect(cleanText(input, 200)).not.toContain(leak);
    }
    for (const safe of [
      "Mercado 2/10",
      "Venc 05/01",
      "Conta de luz",
      "Pag Seguro 12 vezes",
    ]) {
      expect(cleanText(safe)).toBe(safe);
    }
  });
});
