import { describe, expect, it } from "vitest";
import { computeMonthClose } from "./close";
import { categories, data, entry, recurring } from "./fixtures";

describe("fechamento", () => {
  it("mês sem dados", () => {
    expect(computeMonthClose(data(), "2026-07")).toMatchObject({
      closed: true,
      spent: 0,
      saved: 0,
      overBudget: [],
      subscriptions: [],
      cuts: [],
    });
    expect(computeMonthClose(data(), "2026-08").closed).toBe(false);
  });

  it("acima do teto, assinaturas sem repetir e 3 cortes do maior para o menor", () => {
    const monthly = (description: string, amount: number, category: string) =>
      ["05", "06", "07"].map((m) =>
        entry({ date: `2026-${m}-03`, description, amount, category }),
      );
    const d = data({
      categories: categories({ restaurantes: 500, lazer: 100 }),
      recurring: [
        recurring({
          description: "Netflix",
          category: "assinaturas",
          amount: 60,
        }),
      ],
      entries: [
        ...monthly("Netflix", -60, "assinaturas"),
        ...monthly("Academia Corpo", -150, "saude"),
        entry({
          date: "2026-07-10",
          description: "Jantar",
          amount: -900,
          category: "restaurantes",
        }),
        entry({
          date: "2026-07-11",
          description: "Show",
          amount: -400,
          category: "lazer",
        }),
        entry({
          date: "2026-07-12",
          description: "Sapato",
          amount: -50,
          category: "compras",
        }),
        entry({
          date: "2026-07-13",
          description: "Sofa",
          amount: -200,
          category: "casa",
          installment_number: 3,
          total_installments: 9,
        }),
      ],
    });
    const close = computeMonthClose(d, "2026-07");
    expect(close.overBudget.map((o) => [o.label, o.excess])).toEqual([
      ["Restaurantes", 400],
      ["Lazer", 300],
    ]);
    expect(
      close.subscriptions.map((s) => [s.description, s.monthlyAmount]),
    ).toEqual([
      ["Academia Corpo", 150],
      ["Netflix", 60],
    ]);
    expect(close.cuts.map((c) => c.monthlySaving)).toEqual([400, 300, 210]);
  });

  it("restaurantes dentro do teto: 30% do gasto", () => {
    const d = data({
      entries: [
        entry({ date: "2026-07-10", amount: -200, category: "restaurantes" }),
      ],
    });
    expect(computeMonthClose(d, "2026-07").cuts).toMatchObject([
      { monthlySaving: 60 },
    ]);
  });
});
