import { describe, expect, it } from "vitest";
import type { LedgerEntry } from "@/core/ledger/types";
import { latestMonthWithEntries } from "./useLedger";

const e = (account_id: string, date: string) => ({ account_id, date, reference_month: null }) as LedgerEntry;

describe("mês inicial do Extrato", () => {
  const rows = [e("a", "2026-12-30"), e("b", "2026-11-02"), e("a", "2027-02-10")];
  it("abre no último mês com lançamentos, sem ir para o futuro", () => {
    expect(latestMonthWithEntries(rows, "", "2027-01")).toBe("2026-12");
    expect(latestMonthWithEntries(rows, "b", "2027-01")).toBe("2026-11");
    expect(latestMonthWithEntries([], "", "2027-01")).toBe("2027-01");
  });
});
