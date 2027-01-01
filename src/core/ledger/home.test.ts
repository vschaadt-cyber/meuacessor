import { describe, expect, it } from "vitest";
import { addMonths, bankBrand, bankGroups, cardSummaries, monthFlow, openBillEstimate, paymentMethod, pixSummary, upcomingItems } from "./home";
import type { LedgerAccount, LedgerBill, LedgerEntry } from "./types";

const base: LedgerAccount = {
  id: "nu",
  kind: "bank",
  name: "Nubank",
  institution: "Nubank",
  number: null,
  default_entity: "pessoal",
  balance: 1000,
  available_balance: null,
  swept_cash: null,
  credit_limit: null,
  available_limit: null,
  closing_day: null,
  due_day: null,
  origin: "pluggy",
  active: true,
  last_synced_at: null,
};
const sicoob: LedgerAccount = { ...base, id: "si", name: "Sicoob", institution: "Sicoob", balance: 500 };
const card: LedgerAccount = {
  ...base,
  id: "nucard",
  kind: "card",
  name: "Nubank platinum",
  balance: 800,
  credit_limit: 10000,
  available_limit: 9200,
};

function entry(p: Partial<LedgerEntry>): LedgerEntry {
  return {
    id: Math.random().toString(36).slice(2),
    account_id: "nu",
    bill_id: null,
    date: "2026-12-05",
    description: "x",
    description_raw: null,
    amount: -100,
    flow: "expense",
    category: "outros",
    entity: "pessoal",
    status: "classified",
    origin: "pluggy",
    reference_month: null,
    installment_number: null,
    total_installments: null,
    superseded: false,
    raw: null,
    ...p,
  };
}

const purchase = (p: Partial<LedgerEntry>) => entry({ account_id: "nucard", ...p });

function bill(p: Partial<LedgerBill>): LedgerBill {
  return {
    id: "b1",
    account_id: "nucard",
    reference_month: "2026-12",
    closing_date: null,
    due_date: "2026-12-10",
    total: 900,
    paid: true,
    paid_at: "2026-12-10",
    origin: "pluggy",
    superseded: false,
    ...p,
  };
}

describe("bancos", () => {
  it("reconhece a marca pelo nome ou instituição", () => {
    expect(bankBrand({ name: "Bradesco Pessoa Física", institution: null }).key).toBe("bradesco");
    expect(bankBrand({ name: "SICOOB GIGATEC", institution: null }).name).toBe("Sicoob");
    expect(bankBrand({ name: "Banco Qualquer", institution: null }).key).toBe("banco qualquer");
  });

  it("agrupa contas do mesmo banco e ignora cartões", () => {
    const g = bankGroups([base, { ...base, id: "nu2", balance: 50 }, sicoob, card]);
    expect(g.map((x) => [x.brand.key, x.balance])).toEqual([
      ["nubank", 1050],
      ["sicoob", 500],
    ]);
  });
});

describe("cartões", () => {
  it("calcula limite usado e próximo vencimento depois de fatura paga", () => {
    const [c] = cardSummaries([card], [bill({})], [purchase({ bill_forecast: "2027-01", amount: -300 })], "2026-12-13");
    expect(c.monthBill).toBe(300); // não o total devido
    expect(c.billClosed).toBe(false);
    expect(c.totalOwed).toBe(800);
    expect(c.used).toBe(800);
    expect(c.usedPct).toBeCloseTo(8);
    expect(c.nextDue).toBe("2027-01-10");
    expect(c.closedUnpaid).toBeNull();
  });

  it("mantém o vencimento da fatura fechada ainda não paga", () => {
    const [c] = cardSummaries([card], [bill({ due_date: "2026-12-20", paid: false })], [], "2026-12-13");
    expect(c.nextDue).toBe("2026-12-20");
    expect(c.closedUnpaid?.id).toBe("b1");
    expect(c.monthBill).toBe(900);
    expect(c.billClosed).toBe(true);
  });

  it("fatura parcial: ignora pagamento, abate estorno e projeta parcela que o banco não mandou", () => {
    const rows = [
      purchase({ amount: -100, bill_forecast: "2027-01" }),
      purchase({ amount: 900, flow: "card_payment", description: "Pagamento recebido", bill_forecast: "2027-01" }),
      purchase({ amount: 10, flow: "card_payment", description: "Estorno de Uber", bill_forecast: "2027-01" }),
      // 2/3 não veio: projeta
      purchase({ amount: -50, installment_number: 1, total_installments: 3, bill_forecast: "2026-12" }),
      // 2/6 já veio, com centavos de diferença: não repete
      purchase({ amount: -22.7, installment_number: 1, total_installments: 6, bill_forecast: "2026-12" }),
      purchase({ amount: -22.66, installment_number: 2, total_installments: 6, bill_forecast: "2027-01" }),
      // última parcela: acabou
      purchase({ amount: -70, installment_number: 3, total_installments: 3, bill_forecast: "2026-12" }),
      // parcela futura fica fora
      purchase({ amount: -22.66, installment_number: 3, total_installments: 6, bill_forecast: "2027-02" }),
    ];
    expect(openBillEstimate(rows, "nucard", "2027-01")).toBe(162.66);
    expect(openBillEstimate([], "nucard", "2027-01")).toBeNull();
  });

  it("cartão que fecha no mês anterior ao vencimento usa as compras certas", () => {
    const rows = [
      purchase({ amount: -200, bill_forecast: "2026-12" }),
      purchase({ amount: -40, bill_forecast: "2027-01" }),
    ];
    const [c] = cardSummaries([card], [bill({ closing_date: "2026-11-27" })], rows, "2027-01-01");
    expect(c.nextDue).toBe("2027-01-10");
    expect(c.monthBill).toBe(200);
  });

  it("sem dados da fatura, não chuta o total devido", () => {
    const [c] = cardSummaries([card], [bill({})], [], "2026-12-13");
    expect(c.monthBill).toBeNull();
  });

  it("soma meses sem estourar o fim do mês", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
  });
});

describe("Pix", () => {
  it("separa enviado e recebido, sem transferências próprias", () => {
    const rows = [
      entry({ amount: -50, raw: { operationType: "PIX", receiverName: "Maria" } }),
      entry({ amount: -30, raw: { operationType: "PIX", receiverName: "Maria" } }),
      entry({ amount: 200, flow: "income", raw: { operationType: "PIX", payerName: "Cliente" } }),
      entry({ amount: -500, flow: "transfer", raw: { operationType: "PIX" } }),
      entry({ amount: -40, raw: { operationType: "BOLETO" } }),
      entry({ amount: -10, date: "2026-11-30", raw: { operationType: "PIX" } }),
    ];
    const p = pixSummary(rows, [base], "2026-12", "2026-12-13");
    expect(p.sent).toBe(80);
    expect(p.received).toBe(200);
    expect(p.topSent[0]).toMatchObject({ name: "Maria", total: 80, count: 2 });
  });

  it("classifica o meio de pagamento", () => {
    expect(paymentMethod(entry({ raw: { operationType: "PIX" } }), "bank")).toBe("pix");
    expect(paymentMethod(entry({ description: "PIX ENVIADO JOAO" }), "bank")).toBe("pix");
    expect(paymentMethod(entry({ raw: { operationType: "PACOTE_TARIFA_SERVICOS" } }), "bank")).toBe("fee");
    expect(paymentMethod(entry({}), "card")).toBe("card");
  });
});

describe("fluxo do mês", () => {
  it("acumula recebido menos pago e projeta o fim do mês", () => {
    const rows = [
      entry({ date: "2026-12-02", amount: 1000, flow: "income" }),
      entry({ date: "2026-12-05", amount: -300 }),
      entry({ date: "2026-12-06", amount: -200, flow: "transfer" }),
    ];
    const upcoming = [{ date: "2026-12-20", description: "Luz", amount: -100, kind: "recorrente" as const, refId: "r" }];
    const f = monthFlow(rows, [base, sicoob, card], "2026-12", "2026-12-13", upcoming);
    expect(f.current).toBe(1500);
    expect(f.received).toBe(1000);
    expect(f.paid).toBe(300);
    expect(f.result).toBe(700);
    expect(f.projectedResult).toBe(600);
    expect(f.projectedEnd).toBe(1400);
    expect(f.series[0].realized).toBe(0);
    expect(f.series[12]).toMatchObject({ day: 13, realized: 700, projected: 700 });
    expect(f.series[30]).toMatchObject({ day: 31, realized: null, projected: 600 });
  });

  it("mês passado usa o saldo do último dia", () => {
    const rows = [entry({ date: "2026-11-20", amount: -100 }), entry({ date: "2026-12-02", amount: 300, flow: "income" })];
    const f = monthFlow(rows, [base], "2026-11", "2026-12-13", []);
    expect(f.current).toBe(700);
    expect(f.series.at(-1)?.realized).toBe(-100);
  });
});

describe("o que vence", () => {
  it("inclui fatura aberta estimada sem duplicar fatura fechada", () => {
    const cards = cardSummaries([card], [bill({})], [purchase({ bill_forecast: "2027-01", amount: -300 })], "2026-12-13");
    const items = upcomingItems(
      [{ kind: "recorrente", ref_id: "r", description: "Luz", due_date: "2026-12-15", amount: 120, paid: false, entity: "pessoal" }],
      [entry({ date: "2026-12-14", amount: -40 })],
      [base, card],
      cards,
      "2026-12-13",
      "2027-01-12",
    );
    expect(items.map((i) => [i.date, i.amount])).toEqual([
      ["2026-12-14", -40],
      ["2026-12-15", -120],
      ["2027-01-10", -300],
    ]);
  });
});
