import { describe, expect, it } from "vitest";
import { billsByMonth, billsOfMonth, computeCash, displayAccountName, openBillsOfMonth, sumBills } from "./cash";
import type { LedgerAccount, LedgerBill, LedgerEntry } from "./types";

const bank: LedgerAccount = {
  id: "bank",
  kind: "bank",
  name: "SICOOB GIGATEC",
  institution: null,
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
const card: LedgerAccount = { ...bank, id: "card", kind: "card", name: "SICOOB VISA" };

function entry(p: Partial<LedgerEntry>): LedgerEntry {
  return {
    id: Math.random().toString(36).slice(2),
    account_id: "bank",
    bill_id: null,
    date: "2026-09-10",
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

describe("visão por caixa", () => {
  it("não conta compras do cartão e o pagamento da fatura duas vezes", () => {
    const purchases = [300, 700, 1000].map((v) =>
      entry({ account_id: "card", amount: -v, flow: "expense", reference_month: "2026-09" }),
    );
    const mirror = entry({ account_id: "card", amount: 2000, flow: "card_payment", reference_month: "2026-09" });
    const bankDebit = entry({ amount: -2000, flow: "card_payment", date: "2026-09-04" });

    const t = computeCash([...purchases, mirror, bankDebit], [bank, card], "2026-09");
    expect(t.expense).toBe(2000); // X uma vez, nunca 2X
    expect(t.cardRows).toHaveLength(4);
  });

  it("entradas usam créditos bancários reais e transferência/aplicação ficam de fora", () => {
    const t = computeCash(
      [
        entry({ amount: 10929.59, flow: "income", date: "2026-09-02" }),
        entry({ amount: -1000, flow: "transfer", date: "2026-09-01" }),
        entry({ amount: -11056.36, flow: "investment", date: "2026-09-02" }),
        entry({ amount: -516, flow: "expense", date: "2026-09-10" }),
      ],
      [bank, card],
      "2026-09",
    );
    expect(t.income).toBe(10929.59);
    expect(t.expense).toBe(516);
    expect(t.net).toBeCloseTo(10413.59, 2);
    expect(t.transferRows).toHaveLength(1);
    expect(t.investmentRows).toHaveLength(1);
  });

  it("ignora espelho positivo de pagamento em conta e lançamentos substituídos", () => {
    const t = computeCash(
      [
        entry({ amount: 2000, flow: "card_payment" }),
        entry({ amount: -50, superseded: true }),
        entry({ amount: -50 }),
      ],
      [bank],
      "2026-09",
    );
    expect(t.income).toBe(0);
    expect(t.expense).toBe(50);
  });

  it("soma das listas bate com os cards", () => {
    const rows = [
      entry({ amount: 100, flow: "income" }),
      entry({ amount: -30 }),
      entry({ amount: -20 }),
    ];
    const t = computeCash(rows, [bank], "2026-09");
    expect(t.incomeRows.reduce((s, e) => s + Math.abs(e.amount), 0)).toBe(t.income);
    expect(t.expenseRows.reduce((s, e) => s + Math.abs(e.amount), 0)).toBe(t.expense);
  });

  it("normaliza nomes de contas apenas na apresentação", () => {
    expect(displayAccountName("SICOOB GIGATEC")).toBe("Sicoob");
    expect(displayAccountName("Nubank Ultravioleta")).toBe("Nubank");
    expect(displayAccountName("Porto Bank")).toBe("Porto");
    expect(displayAccountName("Nubank (arquivo)")).toBe("Nubank (arquivo)");
  });

  it("faturas do mês: vencimento exato, paga fora do aberto, superseded ignorada", () => {
    const bills = [
      // referência julho, vence em agosto (Bradesco): pertence a agosto
      { id: "1", total: 300, paid: false, superseded: false, reference_month: "2026-07", due_date: "2026-08-10" },
      { id: "2", total: 700, paid: false, superseded: false, reference_month: "2026-09", due_date: "2026-09-11" },
      { id: "3", total: 500, paid: true, superseded: false, reference_month: "2026-09", due_date: "2026-09-10" },
      { id: "4", total: 800, paid: false, superseded: true, reference_month: "2026-09", due_date: "2026-09-15" },
      // referência agosto, vence em setembro (Porto)
      { id: "5", total: 100, paid: false, superseded: false, reference_month: "2026-08", due_date: "2026-09-15" },
    ] as LedgerBill[];

    expect(billsOfMonth(bills, "2026-08").map((b) => b.id)).toEqual(["1"]);
    expect(sumBills(billsOfMonth(bills, "2026-09"))).toBe(1300);
    expect(openBillsOfMonth(bills, "2026-09").map((b) => b.id)).toEqual(["2", "5"]);
    expect(sumBills(openBillsOfMonth(bills, "2026-09"))).toBe(800);

    const chart = billsByMonth(bills, ["2026-09"])[0];
    expect(chart).toMatchObject({ total: 1300, paid: 500, open: 800 });
    // o painel abre exatamente o mesmo conjunto do card
    expect(sumBills(billsOfMonth(bills, "2026-09"))).toBe(chart.total);
  });
});
