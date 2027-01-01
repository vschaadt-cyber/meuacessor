import { describe, expect, it } from "vitest";
import { computeMonthClose } from "./close";
import { monthCsvRows } from "./csv";
import { computeSummary } from "./forecast";
import { data, entry, recurring } from "./fixtures";

const rent = (p: Parameters<typeof recurring>[0] = {}) =>
  recurring({
    description: "Aluguel",
    amount: 3000,
    match_key: "imobiliaria",
    category: "casa",
    due_day: 5,
    ...p,
  });
const ted = (p: Parameters<typeof entry>[0] = {}) =>
  entry({
    date: "2026-08-05",
    description: "TED IMOBILIARIA XYZ",
    amount: -3000,
    flow: "transfer",
    category: "outros",
    ...p,
  });

describe("recorrente pago por transferência ou boleto, sem linha de pagamento", () => {
  it("conta no realizado do mês e continua lá depois que o mês vira, no fechamento e no CSV", () => {
    const d = data({ recurring: [rent()], entries: [ted()] });
    expect(computeSummary(d, "2026-08")).toMatchObject({
      spent: 3000,
      committed: 0,
      forecast: 3000,
    });
    d.today = "2026-09-10";
    expect(computeSummary(d, "2026-08")).toMatchObject({
      spent: 3000,
      forecast: 3000,
    });
    expect(computeMonthClose(d, "2026-08").spent).toBe(3000);
    expect(monthCsvRows(d, "2026-08")[1]).toEqual([
      { date: "2026-08-05" },
      "Aluguel",
      "Casa",
      "Sicoob",
      null,
      3000,
      "Realizado",
    ]);
  });

  it("uma vez só, mesmo com dois recorrentes, marcado como pago ou recorrente desativado", () => {
    const two = data({ recurring: [rent(), rent()], entries: [ted()] });
    expect(computeSummary(two, "2026-08")).toMatchObject({
      spent: 3000,
      committed: 3000,
    });
    const r = rent({ payment_method: "dinheiro" });
    const recurringPayments = [
      {
        recurring_id: r.id,
        month: "2026-08",
        paid: true,
        amount: null,
        entry_id: null,
      },
    ];
    const marked = data({
      recurring: [r],
      entries: [ted()],
      recurringPayments,
    });
    expect(computeSummary(marked, "2026-08")).toMatchObject({
      spent: 3000,
      committed: 0,
    });
    const inactive = data({
      today: "2026-09-10",
      recurring: [rent({ active: false })],
      entries: [ted()],
    });
    expect(computeSummary(inactive, "2026-08").spent).toBe(3000);
  });

  it("gasto normal que casa tem prioridade: a transferência não soma junto", () => {
    const d = data({
      recurring: [rent()],
      entries: [
        ted(),
        ted({
          flow: "expense",
          category: "casa",
          description: "Boleto Imobiliaria",
        }),
      ],
    });
    expect(computeSummary(d, "2026-08")).toMatchObject({
      spent: 3000,
      committed: 0,
    });
  });

  it("paid=false marcado à mão segue como compromisso", () => {
    const r = rent();
    const recurringPayments = [
      {
        recurring_id: r.id,
        month: "2026-08",
        paid: false,
        amount: null,
        entry_id: null,
      },
    ];
    const d = data({ recurring: [r], entries: [ted()], recurringPayments });
    expect(computeSummary(d, "2026-08")).toMatchObject({
      spent: 0,
      committed: 3000,
    });
  });

  it("não casa entrada, loja, conta fora do orçamento, varredura ou agendada", () => {
    const d = data({
      recurring: [rent()],
      entries: [
        ted({ amount: 3000 }),
        ted({ entity: "archer" }),
        ted({ account_id: "porto" }),
        ted({ operation_type: "APLICACAO_APLIC_FINANCEIRA" }),
        ted({ date: "2026-08-28" }),
      ],
    });
    expect(computeSummary(d, "2026-08")).toMatchObject({
      spent: 0,
      committed: 3000,
    });
  });

  it("boleto classificado como card_payment conta; pagamento de fatura nunca", () => {
    const boleto = (description: string, p: Parameters<typeof entry>[0] = {}) =>
      ted({ flow: "card_payment", description, ...p });
    const paid = data({
      recurring: [rent()],
      entries: [boleto("PAGAMENTO-BOLETO IMOBILIARIA XYZ")],
    });
    expect(computeSummary(paid, "2026-08")).toMatchObject({
      spent: 3000,
      committed: 0,
    });

    for (const entries of [
      [boleto("PAGTO CARTAO IMOBILIARIA")],
      [boleto("PAGAMENTO FATURA IMOBILIARIA")],
      [boleto("BOLETO INTERCREDIS IMOBILIARIA")],
      [
        boleto("PAGAMENTO-BOLETO IMOBILIARIA", {
          operation_type: "PAGAMENTO_FATURA",
        }),
      ],
      [
        boleto("PAGAMENTO-BOLETO IMOBILIARIA"),
        entry({
          account_id: "card",
          date: "2026-08-06",
          amount: 3000,
          flow: "card_payment",
        }),
      ],
    ]) {
      expect(
        computeSummary(data({ recurring: [rent()], entries }), "2026-08"),
      ).toMatchObject({
        spent: 0,
        committed: 3000,
      });
    }
  });
});
