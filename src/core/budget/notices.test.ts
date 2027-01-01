import { describe, expect, it } from "vitest";
import { planNotices } from "./notices";
import { categories, data, entry, saving } from "./fixtures";
import type { NoticePlan, NoticeState } from "./types";

/** Simula o que o servidor grava. */
function apply(state: NoticeState[], plan: NoticePlan): NoticeState[] {
  const out = state.map((s) => ({ ...s }));
  const insert = (list: NoticePlan["create"], dismissed: boolean) => {
    for (const d of list) {
      if (!out.some((s) => s.dedupe_key === d.dedupe_key)) {
        out.push({
          dedupe_key: d.dedupe_key,
          kind: d.kind,
          dismissed,
          resolved: false,
        });
      }
    }
  };
  insert(plan.silent, true);
  insert(plan.create, false);
  for (const s of out)
    if (plan.resolve.includes(s.dedupe_key)) s.resolved = true;
  return out;
}
const open = (s: NoticeState[]) =>
  s.filter((n) => !n.dismissed && !n.resolved).map((n) => n.dedupe_key);
const spentData = (v: number) => data({ entries: [entry({ amount: -v })] });

describe("avisos de limite", () => {
  it("70, 90 e 100 um de cada vez, sem repetir", () => {
    let state = apply([], planNotices(spentData(5600), []));
    expect(open(state)).toEqual(["limit:total:2026-08:70"]);
    expect(apply(state, planNotices(spentData(5600), state))).toEqual(state);
    state = apply(state, planNotices(spentData(7200), state));
    expect(open(state)).toEqual(["limit:total:2026-08:90"]);
    state = apply(state, planNotices(spentData(8000), state));
    expect(open(state)).toEqual(["limit:total:2026-08:100"]);
    expect(state).toHaveLength(3);
  });

  it("salto direto para 100: menores vão em silent", () => {
    const plan = planNotices(spentData(9000), []);
    expect(plan.create.map((d) => d.dedupe_key)).toEqual([
      "limit:total:2026-08:100",
    ]);
    expect(plan.silent.map((d) => d.dedupe_key)).toEqual([
      "limit:total:2026-08:70",
      "limit:total:2026-08:90",
    ]);
  });

  it("dispensado não volta, nem nível menor quando o gasto recua", () => {
    const state = apply([], planNotices(spentData(9000), [])).map((s) => ({
      ...s,
      dismissed: true,
    }));
    expect(planNotices(spentData(9000), state).create).toEqual([]);
    expect(planNotices(spentData(5600), state).create).toEqual([]);
  });

  it("recuo resolve o aviso aberto; subir de novo ao mesmo nível não repete", () => {
    let state = apply([], planNotices(spentData(9000), []));
    state = apply(state, planNotices(spentData(7500), state));
    expect(open(state)).toEqual([]);
    state = apply(state, planNotices(spentData(9000), state));
    expect(open(state)).toEqual([]);

    let partial = apply([], planNotices(spentData(5600), []));
    partial = apply(partial, planNotices(spentData(100), partial));
    expect(open(partial)).toEqual([]);
    expect(open(apply(partial, planNotices(spentData(7300), partial)))).toEqual(
      ["limit:total:2026-08:90"],
    );
  });

  it("teto de categoria usa o id; mês anterior é resolvido", () => {
    const d = spentData(800);
    d.categories = categories({ mercado: 1000 });
    const old: NoticeState = {
      dedupe_key: "limit:total:2026-07:100",
      kind: "budget_limit",
      dismissed: false,
      resolved: false,
    };
    const plan = planNotices(d, [old]);
    expect(plan.create.map((c) => c.dedupe_key)).toEqual([
      "limit:cat:fallback-mercado:2026-08:70",
    ]);
    expect(plan.resolve).toEqual([old.dedupe_key]);
  });

  it("mês sem dados não avisa", () => {
    expect(planNotices(data(), [])).toEqual({
      create: [],
      silent: [],
      resolve: [],
    });
  });
});

describe("aviso de guardar", () => {
  const pay = (id: string, date: string) =>
    entry({ id, date, amount: 6000, flow: "income", category: "outros" });

  it("2 pagamentos: o novo resolve o anterior com o valor acumulado; meta atingida resolve", () => {
    const one = data({ entries: [pay("a", "2026-08-05")] });
    let state = apply([], planNotices(one, []));
    expect(open(state)).toEqual(["save:2026-08:a"]);
    const two = data({
      entries: [pay("a", "2026-08-05"), pay("b", "2026-08-19")],
    });
    const plan = planNotices(two, state);
    expect(plan.create[0].data.amount).toBe(4000);
    state = apply(state, plan);
    expect(open(state)).toEqual(["save:2026-08:b"]);
    two.savings = [saving({ amount: 4000 })];
    expect(open(apply(state, planNotices(two, state)))).toEqual([]);
  });
});

describe("fechamento", () => {
  it("só nos dias 1 a 7, sobre o mês anterior, com dados", () => {
    const d = data({ today: "2026-09-07", entries: [entry()] });
    expect(planNotices(d, []).create.map((c) => c.dedupe_key)).toEqual([
      "close:2026-08",
    ]);
    d.today = "2026-09-08";
    expect(planNotices(d, []).create).toEqual([]);
    expect(planNotices(data({ today: "2026-09-01" }), []).create).toEqual([]);
  });
});

describe("aviso de guardar de mês passado", () => {
  it("é resolvido mesmo sem salário no mês atual", () => {
    const old: NoticeState = {
      dedupe_key: "save:2026-07:a",
      kind: "save_goal",
      dismissed: false,
      resolved: false,
    };
    expect(planNotices(data(), [old]).resolve).toEqual([old.dedupe_key]);
  });
});
