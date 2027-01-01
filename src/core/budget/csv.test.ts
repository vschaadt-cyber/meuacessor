import { describe, expect, it } from "vitest";
import { monthCsvRows, toCsv } from "./csv";
import { data, entry, recurring } from "./fixtures";

describe("toCsv", () => {
  it("BOM, ponto e vírgula, CRLF, vírgula decimal e data br", () => {
    expect(
      toCsv([
        [{ date: "2026-08-05" }, 'Bar "do" Zé; LTDA', -1234.5, null, NaN],
      ]),
    ).toBe('\uFEFF05/08/2026;"Bar ""do"" Zé; LTDA";-1234,50;;\r\n');
  });

  it("neutraliza fórmula em texto, não em número", () => {
    for (const bad of [
      '=HYPERLINK("x")',
      "+1",
      "-1",
      "@SUM(A1)",
      "\t=1",
      "\r=1",
      " =1",
      "\n=1",
      "＝1",
    ]) {
      expect(toCsv([[bad]])).toBe(`\uFEFF"'${bad.replace(/"/g, '""')}"\r\n`);
    }
    expect(toCsv([[-5]])).toBe("\uFEFF-5,00\r\n");
  });
});

describe("monthCsvRows", () => {
  it("realizado e previsto em ordem, sem o que está fora do orçamento", () => {
    const d = data({
      recurring: [recurring()],
      entries: [
        entry({ description: "=cmd", amount: -10 }),
        entry({ account_id: "porto" }),
      ],
    });
    const rows = monthCsvRows(d, "2026-08");
    expect(rows).toHaveLength(3);
    expect(rows[1]).toEqual([
      { date: "2026-08-10" },
      "=cmd",
      "Mercado",
      "Sicoob",
      null,
      10,
      "Realizado",
    ]);
    expect(rows[2][6]).toBe("Previsto");
    expect(toCsv(rows)).toContain(`"'=cmd"`);
  });

  it("mês sem dados: só o cabeçalho", () => {
    expect(monthCsvRows(data(), "2026-08")).toHaveLength(1);
  });
});
