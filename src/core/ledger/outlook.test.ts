import { describe, expect, it } from "vitest";
import type { UpcomingItem } from "./home";
import { cashOutlook } from "./outlook";
import type { LedgerAccount, LedgerEntry } from "./types";

const TODAY = "2026-08-01";
const bank = (p: Partial<LedgerAccount> = {}) =>
  ({
    id: "b",
    kind: "bank",
    default_entity: "pessoal",
    balance: 1000,
    swept_cash: null,
    active: true,
    ...p,
  }) as LedgerAccount;
const due = (date: string, amount: number, refId = date): UpcomingItem => ({
  date,
  amount: -amount,
  description: "conta",
  kind: "recorrente",
  refId,
});
const income = (date: string, amount: number, p: Partial<LedgerEntry> = {}) =>
  ({
    id: date,
    account_id: "b",
    date,
    amount,
    flow: "income",
    category: "outros",
    entity: "pessoal",
    superseded: false,
    ...p,
  }) as LedgerEntry;

describe("cashOutlook", () => {
  it("sem falta quando o saldo cobre tudo", () => {
    const o = cashOutlook([bank()], [], [due("2026-08-10", 400)], TODAY);
    expect(o).toMatchObject({ cash: 1000, out: 400, end: 600, gap: null });
  });

  it("junta vencimentos próximos e pede o total até o último deles", () => {
    const o = cashOutlook(
      [bank()],
      [],
      [
        due("2026-08-11", 3000, "open:x"),
        due("2026-08-10", 1500),
        due("2026-08-20", 900),
      ],
      TODAY,
    );
    expect(o.gap).toMatchObject({
      startsOn: "2026-08-10",
      by: "2026-08-11",
      missing: 3500,
      due: 4500,
      usualIncome: null,
    });
    expect(o.items.map((i) => i.partial)).toEqual([false, true, false]);
    expect(o.end).toBe(-4400);
  });

  it("ignora diferença pequena, conta de empresa e o que passa do período", () => {
    const accounts = [
      bank(),
      bank({ id: "pj", default_entity: "archer", balance: 9000 }),
    ];
    const o = cashOutlook(
      accounts,
      [],
      [due("2026-08-10", 1020), due("2026-09-20", 5000)],
      TODAY,
    );
    expect(o.cash).toBe(1000);
    expect(o.items).toHaveLength(1);
    expect(o.gap).toBeNull();
  });

  it("compara com a mediana do mesmo período dos meses anteriores, sem estornos", () => {
    const entries = [
      income("2026-04-01", 1),
      income("2026-05-05", 1000),
      income("2026-06-05", 5000),
      income("2026-07-05", 3000),
      income("2026-07-06", 800, { category: "ajustes" }),
      income("2026-07-25", 9000),
    ];
    const o = cashOutlook([bank()], entries, [due("2026-08-10", 4000)], TODAY);
    expect(o.gap?.usualIncome).toBe(3000);
  });
});
