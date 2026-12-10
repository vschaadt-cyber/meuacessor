import { describe, expect, it } from "vitest";
import { computeSpending } from "./spending";
import type { LedgerCategory } from "./categories";
import type { LedgerAccount, LedgerEntry } from "./types";

const categories: LedgerCategory[] = [
  {
    id: "1",
    slug: "mercado",
    label: "Mercado",
    color: "#10b981",
    icon: "ShoppingCart",
    group_key: "essencial",
    counts_as_spending: true,
    kind: "expense",
    monthly_budget: 1000,
    is_system: false,
    active: true,
    sort_order: 10,
  },
  {
    id: "2",
    slug: "ajustes",
    label: "Estornos e ajustes",
    color: "#a8a29e",
    icon: "Undo2",
    group_key: "financeiro",
    counts_as_spending: false,
    kind: "expense",
    monthly_budget: null,
    is_system: true,
    active: true,
    sort_order: 320,
  },
  {
    id: "3",
    slug: "outros",
    label: "Outros",
    color: "#64748b",
    icon: "MoreHorizontal",
    group_key: "outros",
    counts_as_spending: true,
    kind: "expense",
    monthly_budget: null,
    is_system: true,
    active: true,
    sort_order: 999,
  },
];

const accounts: LedgerAccount[] = [
  {
    id: "bank",
    kind: "bank",
    name: "Sicoob",
    institution: null,
    number: null,
    default_entity: "pessoal",
    balance: 0,
    available_balance: null,
    swept_cash: null,
    credit_limit: null,
    available_limit: null,
    closing_day: null,
    due_day: null,
    origin: "pluggy",
    active: true,
    last_synced_at: null,
  },
  {
    id: "card",
    kind: "card",
    name: "Nubank",
    institution: null,
    number: null,
    default_entity: "pessoal",
    balance: null,
    available_balance: null,
    swept_cash: null,
    credit_limit: 1000,
    available_limit: 500,
    closing_day: null,
    due_day: null,
    origin: "pluggy",
    active: true,
    last_synced_at: null,
  },
];

let n = 0;
function entry(p: Partial<LedgerEntry>): LedgerEntry {
  n++;
  return {
    id: `e${n}`,
    account_id: "bank",
    bill_id: null,
    date: "2026-08-10",
    description: "Compra",
    description_raw: null,
    amount: -100,
    flow: "expense",
    category: "mercado",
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

const TODAY = "2026-08-20";

describe("computeSpending", () => {
  it("compra no cartão conta como gasto do mês da compra", () => {
    const t = computeSpending(
      [entry({ account_id: "card", amount: -250, reference_month: "2026-09" })],
      accounts,
      categories,
      "2026-08",
      "all",
      TODAY,
    );
    expect(t.total).toBe(250);
  });

  it("pagamento de fatura, transferência e aplicação não contam", () => {
    const rows = [
      entry({ flow: "card_payment", amount: -900 }),
      entry({ flow: "transfer", amount: -300 }),
      entry({ flow: "investment", amount: -500 }),
      entry({ flow: "income", amount: 1000 }),
    ];
    expect(computeSpending(rows, accounts, categories, "2026-08", "all", TODAY).total).toBe(0);
  });

  it("categoria com counts_as_spending=false não conta", () => {
    const t = computeSpending([entry({ category: "ajustes", amount: -80 })], accounts, categories, "2026-08", "all", TODAY);
    expect(t.total).toBe(0);
  });

  it("superseded nunca conta", () => {
    const t = computeSpending([entry({ superseded: true, amount: -70 })], accounts, categories, "2026-08", "all", TODAY);
    expect(t.total).toBe(0);
  });

  it("lançamentos futuros ficam apenas em previstos", () => {
    const t = computeSpending(
      [entry({ date: "2026-08-28", amount: -400 }), entry({ date: "2026-08-02", amount: -100 })],
      accounts,
      categories,
      "2026-08",
      "all",
      TODAY,
    );
    expect(t.total).toBe(100);
    expect(t.upcomingTotal).toBe(400);
    expect(t.upcoming).toHaveLength(1);
  });

  it("filtra por entidade", () => {
    const rows = [entry({ amount: -100 }), entry({ amount: -60, entity: "luminare" })];
    expect(computeSpending(rows, accounts, categories, "2026-08", "pessoal", TODAY).total).toBe(100);
    expect(computeSpending(rows, accounts, categories, "2026-08", "all", TODAY).total).toBe(160);
  });

  it("agrupa por categoria, grupo e estabelecimento; slug desconhecido vira Outros", () => {
    const rows = [
      entry({ amount: -100, description: "Supermercado ABC" }),
      entry({ amount: -50, description: "Supermercado ABC" }),
      entry({ amount: -30, category: "inexistente", description: "Loja X" }),
    ];
    const t = computeSpending(rows, accounts, categories, "2026-08", "all", TODAY);
    expect(t.total).toBe(180);
    expect(t.byCategory[0]).toMatchObject({ slug: "mercado", total: 150, count: 2, budget: 1000 });
    expect(t.byCategory[1]).toMatchObject({ slug: "outros", label: "Outros", total: 30 });
    expect(t.byGroup.find((g) => g.group === "essencial")?.total).toBe(150);
    expect(t.byMerchant[0]).toMatchObject({ name: "Supermercado ABC", total: 150, count: 2 });
  });

  it("conta os lançamentos a revisar do mês", () => {
    const t = computeSpending([entry({ status: "review" })], accounts, categories, "2026-08", "all", TODAY);
    expect(t.reviewRows).toHaveLength(1);
  });
});
