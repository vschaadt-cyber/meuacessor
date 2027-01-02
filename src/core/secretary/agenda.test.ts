import { describe, expect, it } from "vitest";
import { bucketOf, groupItems, needsToday, type LifeItem } from "./agenda";

const today = "2026-12-31";
const item = (id: string, over: Partial<LifeItem> = {}): LifeItem => ({
  id,
  kind: "pendencia",
  title: id,
  detail: "",
  person: "",
  area: "pessoal",
  due_on: null,
  due_time: null,
  origin: "manual",
  ...over,
});

describe("secretária", () => {
  it("separa por prazo, inclusive na virada do ano", () => {
    expect(bucketOf({ kind: "pendencia", due_on: "2026-12-30" }, today)).toBe(
      "atrasado",
    );
    expect(bucketOf({ kind: "compromisso", due_on: today }, today)).toBe(
      "hoje",
    );
    expect(bucketOf({ kind: "recado", due_on: "2027-01-07" }, today)).toBe(
      "proximos",
    );
    expect(bucketOf({ kind: "recado", due_on: "2027-01-08" }, today)).toBe(
      "depois",
    );
    expect(bucketOf({ kind: "recado", due_on: null }, today)).toBe("recados");
    expect(bucketOf({ kind: "pendencia", due_on: null }, today)).toBe(
      "sem_data",
    );
  });

  it("ordena por hora e esconde grupos vazios", () => {
    const groups = groupItems(
      [
        item("tarde", { due_on: today, due_time: "15:00" }),
        item("cedo", { due_on: today, due_time: "08:00" }),
        item("dia todo", { due_on: today }),
      ],
      today,
    );
    expect(groups.map((g) => g.key)).toEqual(["hoje"]);
    expect(groups[0].items.map((i) => i.id)).toEqual([
      "dia todo",
      "cedo",
      "tarde",
    ]);
  });

  it("no Início entra só o que pede atenção hoje", () => {
    const ids = needsToday(
      [
        item("sem data"),
        item("recado", { kind: "recado" }),
        item("velho", { due_on: "2026-12-01" }),
        item("semana", { due_on: "2027-01-03" }),
      ],
      today,
    ).map((i) => i.id);
    expect(ids).toEqual(["velho", "recado"]);
  });
});
