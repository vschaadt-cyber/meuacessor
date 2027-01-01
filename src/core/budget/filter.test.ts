import { describe, expect, it } from "vitest";
import { dedupeEntries, effectiveDate, personalExpenses } from "./filter";
import { computeSummary } from "./forecast";
import { data, entry } from "./fixtures";

const spent = (entries: ReturnType<typeof entry>[]) =>
  computeSummary(data({ entries }), "2026-08").spent;

describe("o que é gasto pessoal", () => {
  it("cartão fora do orçamento não conta", () => {
    expect(
      spent([
        entry({ account_id: "porto" }),
        entry({ account_id: "card", amount: -50 }),
      ]),
    ).toBe(50);
  });

  it("transferência, fatura, aplicação, varredura, loja, ajuste e superseded não contam", () => {
    expect(
      spent([
        entry({ flow: "transfer" }),
        entry({ flow: "card_payment" }),
        entry({ flow: "investment" }),
        entry({ operation_type: "APLICACAO_APLIC_FINANCEIRA" }),
        entry({ operation_type: "RENDIMENTO_APLIC_FINANCEIRA" }),
        entry({ entity: "archer" }),
        entry({ category: "ajustes" }),
        entry({ superseded: true }),
        entry({ amount: 100, flow: "income" }),
      ]),
    ).toBe(0);
  });

  it("conta desconhecida conta (não subestimar)", () => {
    expect(spent([entry({ account_id: "sumiu" })])).toBe(100);
  });
});

describe("arquivo x banco", () => {
  const card = (p: Parameters<typeof entry>[0]) =>
    entry({ account_id: "card", ...p });

  it("mesmo valor até 2 dias conta uma vez e fica o do banco", () => {
    const bank = card({ date: "2026-08-12" });
    const out = dedupeEntries([
      card({ origin: "file", date: "2026-08-10" }),
      bank,
    ]);
    expect(out).toEqual([bank]);
  });

  it("3 dias, outro valor ou outro cartão não casam", () => {
    expect(
      spent([
        card({ origin: "file", date: "2026-08-10" }),
        card({ date: "2026-08-13" }),
      ]),
    ).toBe(200);
    expect(spent([card({ origin: "file" }), card({ amount: -100.01 })])).toBe(
      200.01,
    );
    expect(
      spent([card({ origin: "file" }), entry({ account_id: "bank" })]),
    ).toBe(200);
  });

  it("cada lançamento casa uma vez só, no maior número de pares", () => {
    expect(
      spent([card({ origin: "file" }), card({ origin: "file" }), card({})]),
    ).toBe(200);
    expect(
      spent([
        card({ origin: "file", date: "2026-08-01" }),
        card({ origin: "file", date: "2026-08-03" }),
        card({ date: "2026-08-03" }),
        card({ date: "2026-08-05" }),
      ]),
    ).toBe(200);
  });

  it("parcelas diferentes não se anulam", () => {
    expect(
      dedupeEntries([
        card({
          origin: "file",
          date: "2026-07-05",
          installment_number: 2,
          total_installments: 3,
        }),
        card({
          date: "2026-07-05",
          installment_number: 1,
          total_installments: 3,
        }),
      ]),
    ).toHaveLength(2);
  });
});

describe("data efetiva da parcela", () => {
  it("desloca quando a data é a da compra", () => {
    const e = entry({
      date: "2026-06-15",
      purchase_date: "2026-06-15",
      installment_number: 3,
      total_installments: 5,
    });
    expect(effectiveDate(e)).toBe("2026-08-15");
    expect(personalExpenses(data({ entries: [e] }))[0].date).toBe("2026-08-15");
  });

  it("não desloca 1ª parcela nem data já lançada", () => {
    expect(
      effectiveDate(
        entry({
          date: "2026-06-15",
          purchase_date: "2026-06-15",
          installment_number: 1,
        }),
      ),
    ).toBe("2026-06-15");
    expect(
      effectiveDate(
        entry({
          date: "2026-08-15",
          purchase_date: "2026-06-15",
          installment_number: 3,
        }),
      ),
    ).toBe("2026-08-15");
  });

  it("PDF com data da compra bem antes do vencimento", () => {
    const e = entry({
      origin: "file",
      date: "2026-05-10",
      reference_month: "2026-08",
      installment_number: 3,
      total_installments: 5,
    });
    expect(effectiveDate(e)).toBe("2026-07-10");
  });
});
