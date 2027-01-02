import { describe, expect, it } from "vitest";
import { normalizeFlowAndCategory, NU_PAGAMENTOS_CNPJ } from "./normalize";

const bank = (desc: string, amount: number, raw: any = null, account = "Sicoob") =>
  normalizeFlowAndCategory("bank", amount, desc, raw, account);

describe("normalizeFlowAndCategory", () => {
  it("cartão: positivo é compra, negativo é pagamento de fatura", () => {
    expect(normalizeFlowAndCategory("card", 120, "MERCADO X", null)).toMatchObject({
      flow: "expense",
      amount: -120,
    });
    expect(normalizeFlowAndCategory("card", -500, "PAGAMENTO", null)).toMatchObject({
      flow: "card_payment",
      amount: 500,
      status: "classified",
    });
  });

  it("mesma titularidade e saque viram transferência", () => {
    expect(bank("TED MESMA TIT 1234", -100).flow).toBe("transfer");
    expect(bank("SAQUE CARTAO 24H", -200).flow).toBe("transfer");
    expect(bank("LIBERAÇÃO DE DEPÓSITO BLOQUEADO", 300).flow).toBe("transfer");
  });

  it("boleto Intercredis e PIX para a Nu Pagamentos são pagamento de fatura", () => {
    expect(bank("BOLETO INTERCREDIS 001", -900).flow).toBe("card_payment");
    const raw = { paymentData: { receiver: { documentNumber: { value: "18.236.120/0001-58" } } } };
    expect(bank("PIX ENVIADO", -2097.91, raw).flow).toBe("card_payment");
    expect(NU_PAGAMENTOS_CNPJ).toBe("18236120000158");
  });

  it("devolução de cheque e estorno viram categoria ajustes", () => {
    expect(bank("DEVOL.CHEQUE 123", 450)).toMatchObject({ category: "ajustes", status: "classified" });
    expect(bank("ESTORNO TARIFA", 12)).toMatchObject({ category: "ajustes" });
  });

  it("Nubank: transferência enviada é gasto e recebida é entrada", () => {
    expect(bank("Transferência enviada|João", -150, null, "Nubank").flow).toBe("expense");
    expect(bank("Transferência Recebida|Maria", 150, null, "Nubank").flow).toBe("income");
  });

  it("Nubank: Same person transfer continua transferência", () => {
    const r = bank("Transferência enviada|Vitor", -150, { category: "Same person transfer" }, "Nubank");
    expect(r.flow).toBe("transfer");
    expect(r.status).toBe("classified");
  });

  it("mapeia raw.category da Pluggy para a categoria do app", () => {
    expect(normalizeFlowAndCategory("card", 90, "PAO DE ACUCAR", { category: "Groceries" })).toMatchObject({
      category: "mercado",
      status: "classified",
    });
    expect(normalizeFlowAndCategory("card", 40, "IFOOD", { category: "Food delivery" }).category).toBe("restaurantes");
    expect(normalizeFlowAndCategory("card", 40, "ZARA", { category: "Clothing" }).category).toBe("cat_compras_roupas");
    expect(normalizeFlowAndCategory("card", 40, "IOF", { category: "Tax on financial operations" }).category).toBe(
      "tarifas",
    );
    expect(normalizeFlowAndCategory("card", 40, "X", { category: "Categoria inexistente" }).category).toBeNull();
  });

  it("sem categoria mapeada, gasto entra para revisão", () => {
    expect(bank("COMPRA QUALQUER", -50)).toMatchObject({ category: null, status: "review" });
  });

  it("aplicações e resgates continuam fora do resultado", () => {
    expect(bank("RDC AUTOMATICO", -11056.36).flow).toBe("investment");
    expect(bank("RESGATE RDC AUTOMATICO", 10689.07)).toMatchObject({ flow: "investment", status: "classified" });
  });
});

describe("categorias em português (Pierre)", () => {
  it("mapeia categoria de compra no cartão", () => {
    const r = normalizeFlowAndCategory("card", 50, "Padaria", { category: "Supermercado" });
    expect(r).toMatchObject({ flow: "expense", amount: -50, category: "mercado" });
  });
  it("transferência entre contas do mesmo titular", () => {
    const r = normalizeFlowAndCategory("bank", -100, "Pix enviado", { category: "Transferência mesma titularidade" });
    expect(r.flow).toBe("transfer");
  });
  it("pagamento de fatura pela categoria", () => {
    const r = normalizeFlowAndCategory("bank", -800, "Pagamento", { category: "Pagamento de cartão de crédito" });
    expect(r.flow).toBe("card_payment");
  });
});

describe("depósitos", () => {
  it("cheque e dinheiro contam como receita, liberação de bloqueio não", () => {
    const sameTit = { category: "Transferência mesma titularidade" };
    expect(normalizeFlowAndCategory("bank", 7000, "DEP CHEQUE COOP/AG", sameTit).flow).toBe("income");
    expect(normalizeFlowAndCategory("bank", 3800, "DEP.CHEQUE BLOQ.1D", sameTit).flow).toBe("income");
    expect(normalizeFlowAndCategory("bank", 468, "DEP.DINHEIRO - NOME: FULANO", sameTit).flow).toBe("income");
    expect(normalizeFlowAndCategory("bank", 3800, "LIBERAÇÃO DE DEPÓSITO BLOQUEADO", sameTit).flow).toBe("transfer");
  });
});

it("Bradesco: débito da fatura não conta como gasto de novo", () => {
  expect(bank("GASTOS CARTAO DE CREDITO - DOCTO: 123", -300, null, "Bradesco").flow).toBe("card_payment");
});
