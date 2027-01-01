import { describe, expect, it } from "vitest";
import { candidatesFor, pickEntry, type EntryCandidate } from "./match";
import { parseAccessKey } from "./nfce";
import { parsePhotoAnswer } from "./photo";

// Chave inventada, com dígito verificador válido.
const KEY = "42260112345678000195650010000012341000012340";
const withDigit = (k43: string) => {
  for (let d = 0; d < 10; d++) if (parseAccessKey(k43 + d)) return k43 + d;
  throw new Error("sem dígito");
};
const key = withDigit(KEY.slice(0, 43));

describe("chave de acesso", () => {
  it("lê com espaços e do QR code", () => {
    const spaced = key.replace(/(.{4})/g, "$1 ");
    expect(parseAccessKey(spaced)).toMatchObject({
      key,
      month: "2026-01",
      cnpj: "12345678000195",
      number: 1234,
    });
    for (const sep of ["|", "%7C"]) {
      const url = `https://sat.sef.sc.gov.br/nfce/consulta?p=${[key, "2", "1", "1", "ABC"].join(sep)}`;
      expect(parseAccessKey(url)?.key).toBe(key);
    }
  });
  it("recusa dígito trocado, outro modelo e texto qualquer", () => {
    for (let i = 0; i < 43; i += 6) {
      const wrong =
        key.slice(0, i) + ((Number(key[i]) + 1) % 10) + key.slice(i + 1);
      expect(parseAccessKey(wrong)).toBeNull();
    }
    expect(parseAccessKey("https://example.com")).toBeNull();
    expect(parseAccessKey("")).toBeNull();
  });
});

const receipt = {
  merchant: "Padaria Modelo Ltda",
  issued_on: "2026-11-10",
  total: 100,
  payment: "credito" as const,
  installments: 1,
};
const entry = (p: Partial<EntryCandidate>): EntryCandidate => ({
  id: "a",
  date: "2026-11-10",
  amount: -100,
  account_kind: "card",
  description: "PAD MODELO",
  installment_number: null,
  total_installments: null,
  ...p,
});

describe("nota x lançamento", () => {
  it("valor, meio de pagamento e período", () => {
    const ok = (p: Partial<EntryCandidate>) =>
      candidatesFor(receipt, [entry(p)]).length === 1;
    expect(ok({})).toBe(true);
    expect(ok({ amount: -100.01 })).toBe(false);
    expect(ok({ amount: 100 })).toBe(false);
    expect(ok({ account_kind: "bank" })).toBe(false);
    expect(ok({ date: "2026-11-09" })).toBe(true);
    expect(ok({ date: "2026-11-15" })).toBe(true);
    expect(ok({ date: "2026-11-16" })).toBe(false);
    expect(ok({ date: "2026-11-08" })).toBe(false);
    expect(
      candidatesFor({ ...receipt, payment: "debito" }, [
        entry({ account_kind: "bank" }),
      ]),
    ).toHaveLength(1);
    expect(
      candidatesFor({ ...receipt, payment: "dinheiro" }, [entry({})]),
    ).toHaveLength(0);
  });
  it("parcelado fica na primeira parcela", () => {
    const part = (n: number) =>
      entry({
        amount: -33.33,
        installment_number: n,
        total_installments: 3,
      });
    expect(candidatesFor(receipt, [part(1), part(2)])).toHaveLength(1);
    expect(
      candidatesFor({ ...receipt, installments: 2 }, [part(1)]),
    ).toHaveLength(0);
  });
  it("na dúvida não escolhe; o nome da loja desempata", () => {
    const other = entry({ id: "b", description: "POSTO X" });
    expect(pickEntry(receipt, [entry({}), other])?.id).toBe("a");
    expect(pickEntry(receipt, [other, { ...other, id: "c" }])).toBeNull();
    expect(pickEntry(receipt, [])).toBeNull();
  });
});

describe("resposta da leitura da foto", () => {
  it("aproveita o que serve e anula o resto", () => {
    const r = parsePhotoAnswer(
      'Aqui: {"loja":"Padaria","data":"10/11/2026","total":12.5,"pagamento":"vale","chave":null,' +
        '"itens":[{"descricao":"Pão","quantidade":null,"valor":12.5},{"descricao":"x","valor":"?"}]}',
    );
    expect(r).toEqual({
      merchant: "Padaria",
      issued_on: null,
      total: 12.5,
      payment: null,
      key: null,
      items: [{ descricao: "Pão", valor: 12.5 }],
    });
    expect(parsePhotoAnswer("não consegui")).toBeNull();
    expect(parsePhotoAnswer("{quebrado}")).toBeNull();
  });
});
