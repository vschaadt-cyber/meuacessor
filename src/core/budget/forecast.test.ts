import { describe, expect, it } from "vitest";
import {
  computeCategories,
  computeCommitments,
  computeSummary,
} from "./forecast";
import { categories, data, entry, recurring } from "./fixtures";

const parcel = (k: number, date: string, p: Parameters<typeof entry>[0] = {}) =>
  entry({
    account_id: "card",
    date,
    description: `Loja Sofa ${k}/4`,
    amount: -300,
    installment_number: k,
    total_installments: 4,
    ...p,
  });

describe("parcelas", () => {
  it("projeta só o que falta, a partir da maior parcela", () => {
    const d = data({
      entries: [
        parcel(1, "2026-06-05"),
        parcel(2, "2026-07-05", { amount: -300.5 }),
      ],
    });
    expect(computeCommitments(d, "2026-08")).toMatchObject([
      { kind: "installment", date: "2026-08-05", amount: 300.5 },
    ]);
    expect(computeCommitments(d, "2026-09")).toHaveLength(1);
    expect(computeCommitments(d, "2026-10")).toHaveLength(0);
  });

  it("parcela já lançada (realizada ou futura) não duplica", () => {
    const posted = data({
      entries: [parcel(2, "2026-07-05"), parcel(3, "2026-08-05")],
    });
    expect(computeCommitments(posted, "2026-08")).toEqual([]);
    expect(computeSummary(posted, "2026-08")).toMatchObject({
      spent: 300,
      committed: 0,
    });

    const future = data({
      entries: [parcel(2, "2026-07-28"), parcel(3, "2026-08-28")],
    });
    expect(computeSummary(future, "2026-08")).toMatchObject({
      spent: 0,
      committed: 300,
    });
    expect(computeCommitments(future, "2026-08")[0].kind).toBe("scheduled");
  });

  it("todas as parcelas com a data da compra: uma por mês", () => {
    const p = { purchase_date: "2026-07-05" };
    const d = data({
      entries: [1, 2, 3, 4].map((k) => parcel(k, "2026-07-05", p)),
    });
    for (const m of ["2026-08", "2026-09", "2026-10"]) {
      const s = computeSummary(d, m);
      expect(s.spent + s.committed).toBe(300);
    }
  });

  it("duas compras iguais continuam sendo duas", () => {
    const sameDay = data({
      entries: [parcel(1, "2026-07-05"), parcel(1, "2026-07-05")],
    });
    expect(computeSummary(sameDay, "2026-08").committed).toBe(600);
    const monthsApart = data({
      entries: [parcel(3, "2026-08-05"), parcel(1, "2026-08-06")],
    });
    expect(computeSummary(monthsApart, "2026-09").committed).toBe(600);
  });

  it("série reclassificada para a loja não é projetada", () => {
    const d = data({
      entries: [
        parcel(1, "2026-06-05"),
        parcel(2, "2026-07-05", { entity: "archer" }),
      ],
    });
    expect(computeCommitments(d, "2026-08")).toEqual([]);
  });

  it("cartão fora do orçamento não projeta", () => {
    const d = data({
      entries: [parcel(1, "2026-07-05", { account_id: "porto" })],
    });
    expect(computeCommitments(d, "2026-08")).toEqual([]);
  });
});

describe("recorrentes", () => {
  it("sem lançamento vira compromisso; com lançamento não duplica", () => {
    const r = recurring();
    expect(computeSummary(data({ recurring: [r] }), "2026-08")).toMatchObject({
      spent: 0,
      committed: 120,
    });
    const paid = data({
      recurring: [r],
      entries: [entry({ description: "Internet Fibra", amount: -125 })],
    });
    expect(computeSummary(paid, "2026-08")).toMatchObject({
      spent: 125,
      committed: 0,
    });
  });

  it("sem match_key exige valor ±15%; com match_key não", () => {
    const e = entry({ description: "Internet Fibra", amount: -200 });
    expect(
      computeSummary(
        data({ recurring: [recurring()], entries: [e] }),
        "2026-08",
      ).committed,
    ).toBe(120);
    const k = recurring({ match_key: "FIBRA" });
    expect(
      computeSummary(data({ recurring: [k], entries: [e] }), "2026-08")
        .committed,
    ).toBe(0);
  });

  it("um lançamento casa com um só recorrente", () => {
    const d = data({
      recurring: [
        recurring({ match_key: "fibra" }),
        recurring({ match_key: "fibra" }),
      ],
      entries: [entry({ description: "Fibra", amount: -120 })],
    });
    expect(computeSummary(d, "2026-08")).toMatchObject({
      spent: 120,
      committed: 120,
    });
  });

  it("casa com lançamento futuro e com parcela projetada", () => {
    const future = data({
      recurring: [recurring()],
      entries: [
        entry({
          date: "2026-08-25",
          description: "Internet Fibra",
          amount: -120,
        }),
      ],
    });
    expect(computeSummary(future, "2026-08").committed).toBe(120);
    const inst = data({
      recurring: [recurring({ match_key: "sofa", amount: 300 })],
      entries: [parcel(1, "2026-07-05")],
    });
    expect(computeSummary(inst, "2026-08").committed).toBe(300);
  });

  it("transferência não quita o recorrente (não some do orçamento)", () => {
    const d = data({
      recurring: [recurring()],
      entries: [
        entry({
          description: "Internet Fibra",
          amount: -120,
          flow: "transfer",
        }),
      ],
    });
    expect(computeSummary(d, "2026-08")).toMatchObject({
      spent: 0,
      committed: 120,
    });
  });

  it("pago em dinheiro soma no realizado; pago no banco não soma de novo", () => {
    const pay = (id: string) => [
      {
        recurring_id: id,
        month: "2026-08",
        paid: true,
        amount: 130,
        entry_id: null,
      },
    ];
    const cash = recurring({ payment_method: "dinheiro" });
    expect(
      computeSummary(
        data({ recurring: [cash], recurringPayments: pay(cash.id) }),
        "2026-08",
      ),
    ).toMatchObject({
      spent: 130,
      committed: 0,
    });
    const e = entry({ description: "Internet Fibra", amount: -130 });
    expect(
      computeSummary(
        data({
          recurring: [cash],
          recurringPayments: pay(cash.id),
          entries: [e],
        }),
        "2026-08",
      ).spent,
    ).toBe(130);
  });

  it("pago no boleto/pix sem lançamento segue compromisso; quando chega não duplica", () => {
    for (const payment_method of ["boleto", "pix"]) {
      const r = recurring({ payment_method });
      const recurringPayments = [
        {
          recurring_id: r.id,
          month: "2026-08",
          paid: true,
          amount: null,
          entry_id: null,
        },
      ];
      const d = data({ recurring: [r], recurringPayments });
      expect(computeSummary(d, "2026-08")).toMatchObject({
        spent: 0,
        committed: 120,
      });
      expect(
        computeSummary({ ...d, today: "2026-09-02" }, "2026-08").committed,
      ).toBe(120);
      d.entries = [entry({ description: "Internet Fibra", amount: -120 })];
      expect(computeSummary(d, "2026-08")).toMatchObject({
        spent: 120,
        committed: 0,
      });
    }
  });

  it("pago e ligado a TED conta no realizado uma única vez", () => {
    const rent = recurring({
      description: "Aluguel",
      amount: 2000,
      match_key: "aluguel",
    });
    const condo = recurring({ description: "Condominio", amount: 500 });
    const ted = entry({
      id: "ted",
      date: "2026-08-05",
      description: "TED Aluguel",
      amount: -2000,
      flow: "transfer",
    });
    const link = (recurring_id: string, month = "2026-08") => ({
      recurring_id,
      month,
      paid: true,
      amount: null,
      entry_id: "ted",
    });
    const d = data({
      recurring: [rent, condo],
      entries: [ted],
      recurringPayments: [link(rent.id)],
    });
    expect(computeSummary(d, "2026-08")).toMatchObject({
      spent: 2000,
      committed: 500,
    });
    expect(
      computeCategories(d, "2026-08").find((c) => c.slug === "casa")?.spent,
    ).toBe(2000);

    d.recurringPayments = [
      link(rent.id),
      link(condo.id),
      link(rent.id, "2026-09"),
    ];
    const a = computeSummary(d, "2026-08");
    const b = computeSummary(d, "2026-09");
    expect(a.spent + b.spent).toBe(2000);
  });

  it("ligado a gasto normal não soma de novo", () => {
    const r = recurring();
    const e = entry({ id: "x", description: "Boleto", amount: -120 });
    const recurringPayments = [
      {
        recurring_id: r.id,
        month: "2026-08",
        paid: true,
        amount: 120,
        entry_id: "x",
      },
    ];
    expect(
      computeSummary(
        data({ recurring: [r], entries: [e], recurringPayments }),
        "2026-08",
      ),
    ).toMatchObject({
      spent: 120,
      committed: 0,
    });
  });

  it("fora da vigência, inativo ou da loja não entra", () => {
    const d = data({
      recurring: [
        recurring({ starts_on: "2026-09-01" }),
        recurring({ ends_on: "2026-07-31" }),
        recurring({ active: false }),
        recurring({ entity: "archer" }),
      ],
    });
    expect(computeSummary(d, "2026-08").committed).toBe(0);
  });
});

describe("previsão e por dia", () => {
  it("mês sem dados e divisão por zero", () => {
    const s = computeSummary(data(), "2026-08");
    expect(s).toMatchObject({
      spent: 0,
      committed: 0,
      forecast: 0,
      usedPct: 0,
      level: null,
      available: 8000,
      daysLeft: 12,
    });
    expect(s.perDay).toBe(666.66);
    const zero = data({ entries: [entry()] });
    zero.settings.spending_limit = 0;
    expect(computeSummary(zero, "2026-08")).toMatchObject({
      usedPct: 100,
      level: 100,
      perDay: 0,
    });
  });

  it("sem histórico usa só o ritmo do mês", () => {
    const d = data({
      entries: [
        entry({ amount: -800, date: "2026-08-05" }),
        entry({ amount: -200, date: "2026-08-15" }),
      ],
    });
    expect(computeSummary(d, "2026-08").forecast).toBe(1000 + 50 * 11);
  });

  it("compra grande avulsa conta no realizado mas não vira ritmo diário", () => {
    const d = data({
      today: "2026-08-01",
      entries: [entry({ amount: -5800, date: "2026-08-01" })],
    });
    expect(computeSummary(d, "2026-08")).toMatchObject({
      spent: 5800,
      forecast: 5800,
    });
    d.entries.push(entry({ amount: -100, date: "2026-07-01" }));
    expect(computeSummary(d, "2026-08").forecast).toBeLessThan(5900);
  });

  it("no começo do mês o ritmo é dividido por pelo menos 7 dias", () => {
    const d = data({
      today: "2026-08-01",
      entries: [entry({ amount: -700, date: "2026-08-01" })],
    });
    expect(computeSummary(d, "2026-08").forecast).toBe(700 + 100 * 30);
  });

  it("mistura mês atual e média de 3 meses pela fração decorrida", () => {
    const d = data({
      today: "2026-08-31",
      entries: [entry({ date: "2026-05-01", amount: -9200 })],
    });
    expect(computeSummary(d, "2026-08").forecast).toBe(0);
    d.today = "2026-08-01";
    // p = 1/31, taxa histórica = 9200 / 92 dias = 100
    expect(computeSummary(d, "2026-08").forecast).toBeCloseTo(
      (100 * 30 * 30) / 31,
      1,
    );
  });

  it("parcela e recorrente não entram no ritmo variável", () => {
    const d = data({
      recurring: [recurring()],
      entries: [
        parcel(4, "2026-08-02"),
        entry({ description: "Internet Fibra", amount: -120 }),
      ],
    });
    expect(computeSummary(d, "2026-08").forecast).toBe(420);
  });

  it("mês passado: previsão = realizado; estourado: pode gastar 0", () => {
    const d = data({ entries: [entry({ date: "2026-07-10", amount: -9000 })] });
    expect(computeSummary(d, "2026-07")).toMatchObject({
      forecast: 9000,
      forecastOverLimit: 1000,
      daysLeft: 0,
      perDay: 0,
    });
    const over = data({ entries: [entry({ amount: -9000 })] });
    expect(computeSummary(over, "2026-08")).toMatchObject({
      available: -1000,
      perDay: 0,
      level: 100,
    });
  });

  it("gasto do dia 31 não vaza para o mês seguinte", () => {
    const d = data({
      today: "2026-09-01",
      entries: [entry({ date: "2026-08-31" })],
    });
    expect(computeSummary(d, "2026-09").spent).toBe(0);
    expect(computeSummary(d, "2026-08").spent).toBe(100);
  });
});

describe("categorias", () => {
  it("restaurantes primeiro, depois % usado; sem teto usedPct null", () => {
    const d = data({
      categories: categories({ restaurantes: 500, mercado: 1000, lazer: 0 }),
      entries: [
        entry({ amount: -950 }),
        entry({ category: "casa", amount: -40 }),
      ],
    });
    const rows = computeCategories(d, "2026-08");
    expect(rows.map((r) => r.slug)).toEqual([
      "restaurantes",
      "mercado",
      "lazer",
      "casa",
    ]);
    expect(rows[1]).toMatchObject({ usedPct: 95, level: 90 });
    expect(rows[2]).toMatchObject({ budget: 0, usedPct: 0, level: null });
    expect(rows[3]).toMatchObject({ budget: null, usedPct: null, level: null });
  });
});
