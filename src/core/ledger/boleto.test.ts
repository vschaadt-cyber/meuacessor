import { describe, expect, it } from "vitest";
import { parseBoleto } from "./boleto";

// Código fictício (banco 999).
const CODE = "99991234596789012345767890123457117000000012345";

describe("parseBoleto", () => {
  it("lê valor e vencimento, com ou sem pontuação", () => {
    const expected = { code: CODE, amount: 123.45, dueDate: "2027-01-23" };
    expect(parseBoleto(CODE, "2027-01-01")).toEqual(expected);
    const spaced = `${CODE.slice(0, 5)}.${CODE.slice(5, 10)} ${CODE.slice(10)}`;
    expect(parseBoleto(spaced, "2027-01-01")).toEqual(expected);
  });

  it("recusa código incompleto ou com um número trocado", () => {
    expect(parseBoleto(CODE.slice(1), "2027-01-01")).toBeNull();
    for (const i of [2, 15, 25, 32, 36, 46]) {
      const wrong =
        CODE.slice(0, i) + ((Number(CODE[i]) + 1) % 10) + CODE.slice(i + 1);
      expect(parseBoleto(wrong, "2027-01-01")).toBeNull();
    }
  });
});
