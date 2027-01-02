import { describe, expect, it } from "vitest";
import { candidatesFor, pickEntry, type EntryCandidate } from "./match";
import { parseAccessKey } from "./nfce";
import { parseOfficialText } from "./official";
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

describe("texto copiado da Receita", () => {
  const page = (o: { un: string; total: string; forma: string }) => `NFC-e
DOCUMENTO AUXILIAR DA NOTA FISCAL DO CONSUMIDOR ELETRÔNICA
LOJA INVENTADA LTDA
CNPJ: 12.345.678/0001-95
Rua Um, 10, Centro, CIDADE, SC
FURADEIRA 1/2 800W 220V (Código: 111 )
Qtde.: 1 ${o.un}: ${o.un} Vl. Unit.: 1.300,9\t${o.total}
1.300,90
LIXA N. 80 (Código: 222 )
Qtde.: 4 ${o.un}: ${o.un} Vl. Unit.: 2,95\t${o.total}
11,80

Qtd. total de itens:
2
Valor total R$:
1.312,70
Descontos R$:
12,70
Valor a pagar R$:
1.300,00
${o.forma}:
Valor pago R$:
Cartão de Débito
1.300,00
Informação dos Tributos Totais Incidentes (Lei Federal 12.741/2012) R$
115,68`;
  const expected = {
    merchant: "LOJA INVENTADA LTDA",
    cnpj: "12345678000195",
    total: 1300,
    payment: "debito",
    items: [
      { descricao: "FURADEIRA 1/2 800W 220V", quantidade: 1, valor: 1300.9 },
      { descricao: "LIXA N. 80", quantidade: 4, valor: 11.8 },
    ],
  };

  it("lê a página normal e a traduzida pelo navegador", () => {
    expect(
      parseOfficialText(
        page({ un: "UN", total: "Vl. Total", forma: "Forma de pagamento" }),
      ),
    ).toMatchObject({ ...expected, issued_on: null, key: null });
    expect(
      parseOfficialText(
        page({ un: "ONU", total: "Total Vl.", forma: "Forma de Exercício" }),
      ),
    ).toMatchObject(expected);
  });

  it("com as informações da nota abertas, traz data e chave", () => {
    const text = `${page({ un: "UN", total: "Vl. Total", forma: "Forma de pagamento" })}
Número: 1234 Série: 1 Emissão: 10/01/2026 14:30:00 - Via Consumidor
Protocolo de Autorização: 242260000000000 10/01/2026 14:30:05
Chave de acesso:
${key.replace(/(.{4})/g, "$1 ")}`;
    expect(parseOfficialText(text)).toMatchObject({
      ...expected,
      issued_on: "2026-01-10",
      key,
    });
  });

  it("recusa outro texto e não escolhe entre duas formas de pagamento", () => {
    expect(parseOfficialText("Lista de compras: leite 5,00")).toBeNull();
    const two = page({
      un: "UN",
      total: "Vl. Total",
      forma: "Forma de pagamento",
    }).replace("Cartão de Débito", "Dinheiro\n100,00\nCartão de Débito");
    expect(parseOfficialText(two)?.payment).toBeNull();
  });
});
