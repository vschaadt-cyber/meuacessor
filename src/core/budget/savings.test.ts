import { describe, expect, it } from "vitest";
import { computeSavings, detectSavings, findSalaryPayments } from "./savings";
import { data, entry, saving } from "./fixtures";

const salary = (
  amount: number,
  date = "2026-08-05",
  p: Parameters<typeof entry>[0] = {},
) =>
  entry({
    amount,
    date,
    flow: "income",
    category: "outros",
    description: "Pagamento Empresa",
    ...p,
  });

describe("salário", () => {
  it("em 1 pagamento: meta cheia", () => {
    const d = data({ entries: [salary(12000)] });
    expect(computeSavings(d, "2026-08")).toMatchObject({
      salaryReceived: 12000,
      toSaveNow: 4000,
      remaining: 4000,
    });
  });

  it("em 2 pagamentos: proporcional e sem pedir em dobro", () => {
    const first = data({ entries: [salary(6000)] });
    expect(computeSavings(first, "2026-08").toSaveNow).toBe(2000);
    const second = data({
      entries: [salary(6000), salary(6000, "2026-08-18")],
      savings: [saving({ amount: 2000 })],
    });
    expect(computeSavings(second, "2026-08")).toMatchObject({
      saved: 2000,
      toSaveNow: 2000,
      remaining: 2000,
    });
  });

  it("sem salário ou renda zero não divide por zero", () => {
    expect(computeSavings(data(), "2026-08").toSaveNow).toBe(0);
    const d = data({ entries: [salary(5000)] });
    d.settings.monthly_income = 0;
    expect(computeSavings(d, "2026-08").toSaveNow).toBe(4000);
  });

  it("ignora abaixo do mínimo, ajuste, cartão, futuro e transferência sem salary_match", () => {
    const d = data({
      entries: [
        salary(2999),
        salary(5000, "2026-08-05", { category: "ajustes" }),
        salary(5000, "2026-08-05", { account_id: "card" }),
        salary(5000, "2026-08-25"),
        salary(5000, "2026-08-05", { flow: "transfer" }),
      ],
    });
    expect(findSalaryPayments(d, "2026-08")).toEqual([]);
  });

  it("TED com salary_match conta", () => {
    const d = data({
      entries: [
        salary(6000, "2026-08-05", {
          flow: "transfer",
          description: "TED Empresa Ltda",
        }),
      ],
    });
    d.settings.salary_match = "empresa";
    expect(findSalaryPayments(d, "2026-08")).toHaveLength(1);
  });

  it("retirada reduz o guardado e dispensado não conta", () => {
    const d = data({
      savings: [
        saving({ amount: 1000 }),
        saving({ amount: -300 }),
        saving({ status: "dismissed" }),
      ],
    });
    expect(computeSavings(d, "2026-08").saved).toBe(700);
  });
});

describe("poupança reconhecida", () => {
  const move = (
    amount: number,
    description: string,
    p: Parameters<typeof entry>[0] = {},
  ) => entry({ amount, description, flow: "investment", ...p });

  it("aplicar soma, resgatar subtrai; varredura e outras aplicações nunca", () => {
    const d = data({
      entries: [
        move(-500, "APLIC POUPANCA"),
        move(200, "RESGATE POUPANÇA", { date: "2026-08-11" }),
        move(-900, "APLIC POUPANCA", {
          operation_type: "APLICACAO_APLIC_FINANCEIRA",
        }),
        move(-900, "APLICACAO RDC"),
        move(-900, "POUPANCA", { flow: "expense" }),
      ],
    });
    expect(detectSavings(d).create.map((c) => c.amount)).toEqual([500, -200]);
  });

  it("liga ao registro manual em vez de somar; além de 5 dias cria", () => {
    const e = move(-1000, "Aplicacao poupanca");
    const manual = saving({ date: "2026-08-06" });
    expect(detectSavings(data({ entries: [e], savings: [manual] }))).toEqual({
      create: [],
      link: [{ saving_id: manual.id, entry_id: e.id }],
    });
    expect(
      detectSavings(
        data({ entries: [e], savings: [saving({ date: "2026-08-03" })] }),
      ).create,
    ).toHaveLength(1);
  });

  it("lançamento já registrado (mesmo dispensado) não volta", () => {
    const e = move(-1000, "Poupanca");
    const d = data({
      entries: [e],
      savings: [saving({ entry_id: e.id, status: "dismissed" })],
    });
    expect(detectSavings(d)).toEqual({ create: [], link: [] });
  });

  it("os dois lados da mesma transferência contam uma vez, também na segunda rodada", () => {
    const d = data({
      entries: [
        move(-500, "Transf poupanca"),
        move(500, "Transf poupanca", { account_id: "p" }),
      ],
    });
    d.accounts.push({ ...d.accounts[0], id: "p" });
    const first = detectSavings(d).create;
    expect(first).toMatchObject([{ amount: 500 }]);
    d.savings = [
      saving({ entry_id: first[0].entry_id, origin: "auto", amount: 500 }),
    ];
    expect(detectSavings(d).create).toEqual([]);
  });
});

describe("rendimento não é movimento do dono", () => {
  it("ignora rendimento, juros e remuneração da poupança", () => {
    const d = data({
      entries: [
        "RENDIMENTO POUPANCA",
        "REND POUPANCA",
        "REND.POUPANCA",
        "JUROS POUPANCA",
        "REMUNERAÇÃO POUPANÇA",
      ].map((description) =>
        entry({ description, amount: 12, flow: "investment" }),
      ),
    });
    expect(detectSavings(d)).toEqual({ create: [], link: [] });
  });
});
