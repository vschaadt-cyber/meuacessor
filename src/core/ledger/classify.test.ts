import { describe, expect, it } from "vitest";
import { classifyEntry, merchantKey } from "./classify";

describe("merchantKey", () => {
  it("loja: ignora acento, número e parcela", () => {
    expect(merchantKey("Padaria São João 123 2/5")).toBe("padaria sao joao");
  });

  it("Pix e transferência: a chave é o favorecido, não o texto do banco", () => {
    expect(
      merchantKey(
        "PIX EMITIDO OUTRA IF - Pix enviado|@Maria Exemplo|@***.111.222-**|@",
      ),
    ).toBe("pix maria exemplo");
    expect(merchantKey("Transferência enviada pelo Pix|MARIA EXEMPLO")).toBe(
      "pix maria exemplo",
    );
    expect(
      merchantKey(
        "PIX ENVIADO - DES  Maria Exemplo     09/10 - DOCTO: 1017295",
      ),
    ).toBe("pix maria exemplo");
    expect(
      merchantKey(
        "TRANSF.REALIZADA PIX SICOOB - FAV.: MARIA EXEMPLO|@Transferência Pix|@DONO DA CONTA|@***.333.444-**|@",
      ),
    ).toBe("pix maria exemplo");
  });

  it("não junta pessoas com o mesmo começo de nome", () => {
    const key = (n: string) =>
      merchantKey(`Transferência enviada pelo Pix|${n}`);
    expect(key("Ana Paula da Silva")).not.toBe(key("Ana Paula da Costa"));
  });

  it("sem nome usa os dígitos visíveis; sem nada, fica vazia", () => {
    expect(
      merchantKey(
        "PIX EMITIDO OUTRA IF - Pagamento Pix|@***.111.222-**|@ - Pag",
      ),
    ).toBe("pix 111222");
    expect(merchantKey("PIX EMITIDO OUTRA IF - Pagamento Pix|@ - Pag")).toBe(
      "",
    );
    expect(merchantKey("DÉB.TÍTULO COBRANÇA")).toBe("");
    expect(merchantKey("DÉB.TIT. COBRANÇA EFETIVADO")).toBe("");
  });

  it("regra de uma pessoa não pega o Pix de outra, e chave vazia não casa com nada", () => {
    const rule = {
      id: "r",
      match_key: "pix maria exemplo",
      account_id: null,
      category: "casa",
      entity: null,
      clean_name: null,
      active: true,
    };
    const run = (t: string, r = rule) =>
      classifyEntry(
        {
          description: t,
          description_raw: t,
          category: "outros",
          entity: "pessoal",
        },
        undefined,
        [r as never],
      ).category;
    expect(run("PIX EMITIDO OUTRA IF - Pix enviado|@Maria Exemplo|@")).toBe(
      "casa",
    );
    expect(run("PIX EMITIDO OUTRA IF - Pix enviado|@Pedro Exemplo|@")).toBe(
      "outros",
    );
    expect(run("DÉB.TÍTULO COBRANÇA", { ...rule, match_key: "" })).toBe(
      "outros",
    );
  });
});
