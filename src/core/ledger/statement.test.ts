import { describe, expect, it } from "vitest";
import { groupByDay, inAndOut, matchesQuick } from "./statement";
import type { LedgerEntry } from "./types";

const e = (p: Partial<LedgerEntry>) =>
  ({ date: "2027-01-01", description: "Loja", description_raw: null, amount: -10, flow: "expense", status: "classified", raw: null, ...p }) as LedgerEntry;

describe("filtros rápidos de Movimentações", () => {
  it("transferência não é entrada nem saída", () => {
    const t = e({ flow: "transfer", amount: -1000 });
    expect(matchesQuick(t, "bank", "saidas")).toBe(false);
    expect(matchesQuick(t, "bank", "tudo")).toBe(true);
  });
  it("separa Pix, cartão e sem categoria", () => {
    expect(matchesQuick(e({ raw: { paymentMethod: "PIX" } }), "bank", "pix")).toBe(true);
    expect(matchesQuick(e({}), "bank", "pix")).toBe(false);
    expect(matchesQuick(e({}), "card", "cartao")).toBe(true);
    expect(matchesQuick(e({ status: "review" }), "bank", "revisar")).toBe(true);
  });
  it("agrupa por dia e soma só o que conta", () => {
    const rows = [e({ amount: 50, flow: "income" }), e({ amount: -0.1 }), e({ amount: -0.2, date: "2026-12-31" }), e({ amount: -900, flow: "card_payment", date: "2026-12-31" })];
    expect(groupByDay(rows).map((g) => [g.date, g.rows.length])).toEqual([["2027-01-01", 2], ["2026-12-31", 2]]);
    expect(inAndOut(rows)).toEqual({ in: 50, out: 0.3 });
  });
});
