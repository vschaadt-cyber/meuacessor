import { describe, expect, it } from "vitest";
import { reviewGroups, type ReviewEntry } from "./review";

let n = 0;
const e = (
  description: string,
  amount: number,
  p: Partial<ReviewEntry> = {},
): ReviewEntry => ({
  id: `e${++n}`,
  date: "2026-08-10",
  description,
  description_raw: description,
  amount,
  flow: "expense",
  category: "outros",
  status: "review",
  entity: "pessoal",
  manual_fields: [],
  ...p,
});
const pix = (who: string) => `PIX EMITIDO OUTRA IF - Pix enviado|@${who}|@`;

describe("reviewGroups", () => {
  it("junta o mesmo favorecido, separa os outros e ordena por valor", () => {
    const g = reviewGroups([
      e(pix("Maria Exemplo"), -100),
      e(pix("Pedro Exemplo"), -150),
      e(pix("Maria Exemplo"), -80.1, { date: "2026-08-12" }),
    ]);
    expect(g.map((x) => [x.name, x.count, x.total])).toEqual([
      ["Maria Exemplo", 2, 180.1],
      ["Pedro Exemplo", 1, 150],
    ]);
    expect(g[0].lastDate).toBe("2026-08-12");
  });

  it("boletos sem nome ficam separados e pedem o nome", () => {
    const g = reviewGroups([
      e("DÉB.TÍTULO COBRANÇA", -500),
      e("DÉB.TÍTULO COBRANÇA", -90),
    ]);
    expect(g).toHaveLength(2);
    expect(g[0]).toMatchObject({ key: "", named: false });
  });

  it("sugere a categoria já usada para o favorecido ou a da conta fixa", () => {
    const g = reviewGroups(
      [
        e(pix("Maria Exemplo"), -10),
        e(pix("Maria Exemplo"), -10, {
          status: "classified",
          category: "casa",
        }),
        e("ACADEMIA AZUL", -5),
      ],
      [{ match_key: "academia", category: "saude" }],
    );
    expect(g.map((x) => x.suggestion)).toEqual(["casa", "saude"]);
  });

  it("saque aparece sozinho e sem regra, até o dono dizer que não foi gasto", () => {
    const saque = { flow: "transfer" as const, status: "classified" as const };
    const g = reviewGroups([
      e("SAQUE NA AGENCIA", -900, saque),
      e("SAQUE NA AGENCIA", -900, saque),
      e("SAQUE NA AGENCIA", -900, { ...saque, manual_fields: ["flow"] }),
      e("PIX MESMA TIT.", -50, saque),
    ]);
    expect(g).toHaveLength(2);
    expect(g[0]).toMatchObject({ kind: "saque", key: "", named: true });
  });
});
