import { describe, expect, it } from "vitest";
import { accountCashBalance, reconcileSweepCash, type SweepInvestment, type SweepTx } from "./sweep";

const ITEM = "2c1cd1a4";
const acc = { id: "sicoob", itemId: ITEM, type: "BANK", subtype: "CHECKING_ACCOUNT" };

// Transações reais da conta Sicoob (setembro/2026).
const sicoobTx: SweepTx[] = [
  { id: "t1", date: "2026-09-02", description: "RDC AUTOMÁTICO", amount: -11056.36, operationType: "RENDIMENTO_APLIC_FINANCEIRA" },
  { id: "t2", date: "2026-09-04", description: "RESGATE RDC AUTOMÁTICO", amount: 10689.07, operationType: "RESGATE_APLIC_FINANCEIRA" },
  { id: "t3", date: "2026-09-08", description: "RESGATE RDC AUTOMÁTICO", amount: 40, operationType: "RESGATE_APLIC_FINANCEIRA" },
  { id: "t4", date: "2026-09-10", description: "RESGATE RDC AUTOMÁTICO", amount: 11.9, operationType: "RESGATE_APLIC_FINANCEIRA" },
  { id: "t5", date: "2026-09-10", description: "DÉBITO PACOTE SERVIÇOS", amount: -11.9, operationType: "PACOTE_TARIFA_SERVICOS" },
];

const sweepInv: SweepInvestment = {
  id: "bb41fc0d",
  itemId: ITEM,
  name: "CDB - SICOOB MAXICREDITO",
  type: "FIXED_INCOME",
  subtype: "CDB",
  balance: 315.39,
};

// Controle negativo: investimento real, mesmo item, mesmo tipo/subtipo.
const realInv: SweepInvestment = {
  id: "real-cdb",
  itemId: ITEM,
  name: "CDB LIQUIDEZ DIÁRIA",
  type: "FIXED_INCOME",
  subtype: "CDB",
  balance: 50000,
};

describe("reconcileSweepCash", () => {
  it("identifica a aplicação automática do Sicoob pelo líquido exato", () => {
    const m = reconcileSweepCash(acc, sicoobTx, [sweepInv, realInv]);
    expect(m?.investmentId).toBe("bb41fc0d");
    expect(m?.amount).toBe(315.39);
    expect(m?.evidence.applied).toBeCloseTo(11056.36, 2);
    expect(m?.evidence.redeemed).toBeCloseTo(10740.97, 2);
  });

  it("controle negativo: investimento real sozinho não vira saldo", () => {
    expect(reconcileSweepCash(acc, sicoobTx, [realInv])).toBeNull();
  });

  it("controle negativo: conta sem varredura automática", () => {
    const plain: SweepTx[] = [{ id: "x", date: "2026-09-01", description: "PIX", amount: -10, operationType: "PIX" }];
    expect(reconcileSweepCash(acc, plain, [sweepInv])).toBeNull();
  });

  it("não concilia investimento de outra conexão", () => {
    expect(reconcileSweepCash(acc, sicoobTx, [{ ...sweepInv, itemId: "outro" }])).toBeNull();
  });

  it("ambiguidade (dois candidatos com o mesmo valor) não concilia", () => {
    expect(reconcileSweepCash(acc, sicoobTx, [sweepInv, { ...sweepInv, id: "outro-cdb" }])).toBeNull();
  });

  it("valor divergente por centavos não concilia", () => {
    expect(reconcileSweepCash(acc, sicoobTx, [{ ...sweepInv, balance: 315.4 }])).toBeNull();
  });

  it("tudo resgatado (líquido zero) não concilia", () => {
    const zeroed = [...sicoobTx, { id: "t6", date: "2026-09-11", description: "RESGATE RDC AUTOMÁTICO", amount: 315.39, operationType: "RESGATE_APLIC_FINANCEIRA" }];
    expect(reconcileSweepCash(acc, zeroed, [{ ...sweepInv, balance: 0 }])).toBeNull();
  });

  it("não se aplica a cartão de crédito", () => {
    const card = { id: "c", itemId: ITEM, type: "CREDIT", subtype: "CREDIT_CARD" };
    expect(reconcileSweepCash(card, sicoobTx, [sweepInv])).toBeNull();
  });

  it("é idempotente: mesma entrada, mesmo resultado", () => {
    const a = reconcileSweepCash(acc, sicoobTx, [sweepInv]);
    const b = reconcileSweepCash(acc, sicoobTx, [sweepInv]);
    expect(a).toEqual(b);
  });

  it("saldo em caixa soma saldo do banco + varredura, sem duplicar", () => {
    expect(accountCashBalance({ balance: 0, swept_cash: 315.39 })).toBe(315.39);
    expect(accountCashBalance({ balance: 1797.63, swept_cash: null })).toBe(1797.63);
  });
});
