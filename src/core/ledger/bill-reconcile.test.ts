import { describe, expect, it } from "vitest";
import { billMonth, collectEvidence, reconcileBillPayments, type ReconcileBill } from "./bill-reconcile";

const full = (id: string, amount: number, date: string) => ({
  id,
  amount,
  valueType: "FULL_PAYMENT",
  paymentDate: `${date}T00:00:00.000Z`,
});
const other = (id: string, amount: number, date: string) => ({
  id,
  amount,
  valueType: "OTHER_PAYMENT",
  paymentDate: `${date}T00:00:00.000Z`,
});

function bill(p: Partial<ReconcileBill> & { id: string }): ReconcileBill {
  return { accountId: "sicoob", dueDate: null, total: 0, paid: false, paidAt: null, payments: [], ...p };
}

describe("conciliação de faturas", () => {
  it("quita a fatura anterior com a evidência que vem no payload da fatura seguinte", () => {
    const julho = bill({ id: "jul", dueDate: "2026-07-11", total: 7561.51 });
    const agosto = bill({
      id: "ago",
      dueDate: "2026-08-11",
      total: 9850.54,
      payments: [full("p1", 7561.51, "2026-07-03"), other("p2", 921.95, "2025-08-11")],
    });
    const setembro = bill({
      id: "set",
      dueDate: "2026-09-11",
      total: 8150.61,
      payments: [full("p3", 9850.54, "2026-08-06"), other("p4", 762.88, "2025-09-11")],
    });

    const r = reconcileBillPayments([julho, agosto, setembro]);
    expect(r.get("jul")).toMatchObject({ paid: true, paidAt: "2026-07-03", confirmed: true });
    expect(r.get("ago")).toMatchObject({ paid: true, paidAt: "2026-08-06", confirmed: true });
    // o FULL_PAYMENT dentro do payload de setembro NÃO quita setembro
    expect(r.get("set")).toMatchObject({ paid: false, confirmed: false });
  });

  it("casa com arredondamento em centavos (637,1322 x 637,13)", () => {
    const b = bill({
      id: "nu",
      accountId: "nubank",
      dueDate: "2026-07-10",
      total: 637.1322,
      payments: [full("n1", 637.13, "2026-07-03")],
    });
    // evidência dentro do próprio payload, mas o casamento é por valor + mês do vencimento
    expect(reconcileBillPayments([b]).get("nu")).toMatchObject({ paid: true, paidAt: "2026-07-03" });
  });

  it("ignora estornos, OTHER_PAYMENT e pagamentos de outro mês", () => {
    const b = bill({
      id: "x",
      dueDate: "2026-09-11",
      total: 500,
      payments: [other("o1", 500, "2026-09-05"), full("o2", 500, "2026-07-05"), full("o3", 12.3, "2026-09-05")],
    });
    expect(reconcileBillPayments([b]).get("x")).toMatchObject({ paid: false, confirmed: false });
    expect(collectEvidence([b]).size).toBe(2);
  });

  it("não quita quando a correspondência é ambígua", () => {
    const a = bill({ id: "a", dueDate: "2026-09-11", total: 500, payments: [full("p", 500, "2026-09-02")] });
    const b = bill({ id: "b", dueDate: "2026-09-20", total: 500 });
    const r = reconcileBillPayments([a, b]);
    expect(r.get("a")?.paid).toBe(false);
    expect(r.get("b")?.paid).toBe(false);
  });

  it("descarta ids de pagamento conflitantes", () => {
    const a = bill({ id: "a", dueDate: "2026-09-11", total: 500, payments: [full("dup", 500, "2026-09-02")] });
    const b = bill({ id: "b", dueDate: "2026-10-11", total: 700, payments: [full("dup", 700, "2026-10-02")] });
    expect(collectEvidence([a, b]).size).toBe(0);
    const r = reconcileBillPayments([a, b]);
    expect(r.get("a")?.paid).toBe(false);
    expect(r.get("b")?.paid).toBe(false);
  });

  it("nunca reabre fatura já quitada e é idempotente", () => {
    const paga = bill({ id: "s", dueDate: "2026-09-11", total: 8150.61, paid: true, paidAt: "2026-09-04" });
    const r1 = reconcileBillPayments([paga]);
    expect(r1.get("s")).toMatchObject({ paid: true, paidAt: "2026-09-04", confirmed: false });
    const r2 = reconcileBillPayments([paga]);
    expect(r2.get("s")).toEqual(r1.get("s"));
  });

  it("pagamentos não cruzam contas diferentes", () => {
    const a = bill({ id: "a", accountId: "sicoob", dueDate: "2026-09-11", total: 500 });
    const b = bill({ id: "b", accountId: "nubank", dueDate: "2026-09-10", total: 500, payments: [full("p", 500, "2026-09-02")] });
    const r = reconcileBillPayments([a, b]);
    expect(r.get("a")?.paid).toBe(false);
    expect(r.get("b")?.paid).toBe(true);
  });

  it("mês da fatura vem do vencimento, com fallback na referência", () => {
    expect(billMonth({ due_date: "2026-08-10", reference_month: "2026-07" })).toBe("2026-08");
    expect(billMonth({ due_date: "2026-09-15", reference_month: "2026-08" })).toBe("2026-09");
    expect(billMonth({ due_date: null, reference_month: "2026-07" })).toBe("2026-07");
  });
});
