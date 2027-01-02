import { describe, expect, it } from "vitest";
import { categories, data, entry } from "./fixtures";
import { suggestCeilings } from "./suggest";

// hoje = 2026-08-20; meses fechados: maio, junho, julho (abril só dá o começo do histórico)
const history = (category: string, values: number[]) =>
  values.map((v, i) =>
    entry({ category, amount: -v, date: `2026-0${7 - i}-10` }),
  );
const start = entry({ date: "2026-04-10", amount: -1 });

describe("suggestCeilings", () => {
  it("usa a mediana e não corta quando cabe no limite", () => {
    const p = suggestCeilings(
      data({ entries: [start, ...history("mercado", [1000, 5000, 1204])] }),
    );
    expect(p.months).toEqual(["2026-07", "2026-06", "2026-05"]);
    expect(p.rows).toMatchObject([
      { slug: "mercado", typical: 1204, suggested: 1210, current: null },
    ]);
  });

  it("corta só o estilo de vida, no máximo 30%, e deixa Outros fora dos tetos", () => {
    const d = data({
      entries: [
        start,
        ...history("mercado", [3000, 3000, 3000]),
        ...history("restaurantes", [2000, 2000, 2000]),
        ...history("outros", [6000, 6000, 6000]),
      ],
      categories: categories({ mercado: 2500 }),
    });
    const p = suggestCeilings(d);
    expect(p.rows.map((r) => [r.slug, r.suggested, r.current])).toEqual([
      ["mercado", 3000, 2500],
      ["restaurantes", 1400, null],
    ]);
    expect(p).toMatchObject({
      unclassified: 6000,
      typicalTotal: 11000,
      suggestedTotal: 4400,
    });
  });

  it("sem mês fechado não sugere nada", () => {
    expect(
      suggestCeilings(data({ entries: [entry({ date: "2026-08-03" })] })).rows,
    ).toEqual([]);
  });
});
