import { describe, expect, it } from "vitest";
import { todayISO } from "../ledger/spending";
import {
  addMonthsToDate,
  addMonthsToMonth,
  daysInMonth,
  localHour,
  todayLocal,
} from "./time";

describe("datas em America/Sao_Paulo", () => {
  it("virada do dia, do mês e do ano segue São Paulo, não UTC", () => {
    expect(todayLocal(new Date("2026-09-01T02:59:59Z"))).toBe("2026-08-31");
    expect(todayLocal(new Date("2026-09-01T03:00:00Z"))).toBe("2026-09-01");
    expect(todayLocal(new Date("2027-01-01T01:00:00Z"))).toBe("2026-12-31");
  });

  it("hora local, inclusive meia-noite como 0", () => {
    expect(localHour(new Date("2026-08-10T03:00:00Z"))).toBe(0);
    expect(localHour(new Date("2026-08-10T09:30:00Z"))).toBe(6);
    expect(localHour(new Date("2026-08-10T02:00:00Z"))).toBe(23);
  });

  it("todayISO usa o mesmo relógio", () => {
    expect(todayISO()).toBe(todayLocal());
  });

  it("aritmética de meses respeita o fim do mês", () => {
    expect(addMonthsToDate("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonthsToDate("2026-11-15", 3)).toBe("2027-02-15");
    expect(addMonthsToMonth("2026-01", -1)).toBe("2025-12");
    expect(daysInMonth("2028-02")).toBe(29);
  });
});
