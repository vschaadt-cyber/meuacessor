/**
 * Lê o texto copiado da página da nota no site da Receita (layout nacional da NFC-e). Puro.
 * Tolera a tradução automática do navegador, que troca rótulos ("UN" vira "ONU",
 * "Vl. Total" vira "Total Vl."): os itens são achados pelo "(Código: …)".
 */
import { parseAccessKey } from "./nfce";
import type { PhotoReading } from "./photo";

const MONEY = /\d{1,3}(?:\.\d{3})+,\d{2}|\d+,\d{2}(?!\d)/g;
const num = (s: string) => Number(s.replace(/\./g, "").replace(",", "."));
const DIGITS = (s: string) => s.replace(/\D/g, "");

/** Primeiro valor em dinheiro logo depois do rótulo. */
function moneyAfter(text: string, label: RegExp): number | null {
  const m = label.exec(text);
  if (!m) return null;
  const rest = text.slice(m.index + m[0].length, m.index + m[0].length + 60);
  const value = rest.match(MONEY)?.[0];
  return value ? num(value) : null;
}

function readPayment(text: string): PhotoReading["payment"] {
  const start = text.search(/forma\s+de\s/i);
  if (start < 0) return null;
  const rest = text.slice(start);
  const end = rest.search(/tributos|informa[çc]/i);
  const part = end > 0 ? rest.slice(0, end) : rest.slice(0, 300);
  const found = (
    [
      ["credito", /cr[ée]dito/i],
      ["debito", /d[ée]bito/i],
      ["pix", /\bpix\b/i],
      ["dinheiro", /dinheiro/i],
    ] as const
  ).filter(([, re]) => re.test(part));
  // Duas formas na mesma nota: o dono escolhe.
  return found.length === 1 ? found[0][0] : null;
}

export interface OfficialReading extends PhotoReading {
  cnpj: string | null;
}

/** null = o texto não parece ser de uma nota. */
export function parseOfficialText(input: string): OfficialReading | null {
  const text = input.replace(/\r/g, "").replace(/[\u00a0\t]+/g, " ");
  const cnpjAt = /CNPJ\s*:?\s*(\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2})/i.exec(
    text,
  );

  const codes = [...text.matchAll(/\(\s*C[óo]d(?:igo)?\.?\s*:[^)\n]*\)/gi)];
  const nameStart = (at: number) => {
    const before = text.slice(0, at).trimEnd();
    return before.lastIndexOf("\n") + 1;
  };
  const items = codes.flatMap((c, i) => {
    const from = c.index + c[0].length;
    const next = codes[i + 1];
    let chunk = text.slice(from, next ? nameStart(next.index) : undefined);
    if (!next) {
      const end = chunk.search(
        /\n[^\n]*(?:total de itens|valor total r|valor a pagar|descontos? r)/i,
      );
      if (end >= 0) chunk = chunk.slice(0, end);
    }
    const values = chunk.match(MONEY);
    const descricao = text
      .slice(nameStart(c.index), c.index)
      .trim()
      .slice(0, 200);
    if (!values || !descricao) return [];
    const q = /Qtde?\.?\s*:?\s*([\d.]*\d(?:,\d+)?)/i.exec(chunk)?.[1];
    const quantidade = q ? num(q) : 0;
    return [
      {
        descricao,
        ...(quantidade > 0 ? { quantidade } : {}),
        valor: num(values[values.length - 1]),
      },
    ];
  });

  const gross = moneyAfter(text, /valor\s+total\s+R\$\s*:?/i);
  const discount = moneyAfter(text, /descontos?\s+R\$\s*:?/i) ?? 0;
  const total =
    moneyAfter(text, /valor\s+a\s+pagar\s*(?:R\$)?\s*:?/i) ??
    (gross === null ? null : Math.round((gross - discount) * 100) / 100);
  if (!total && !items.length) return null;

  const key =
    [...text.matchAll(/(?<!\d)\d(?:[ .]?\d){43}(?!\d)/g)]
      .map((m) => parseAccessKey(m[0])?.key)
      .find(Boolean) ?? null;
  const issued = /emiss[ãa]o\D{0,20}(\d{2})\/(\d{2})\/(\d{4})/i.exec(text);
  const merchant = cnpjAt
    ? text
        .slice(0, cnpjAt.index)
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
        .pop()
        ?.slice(0, 100)
    : undefined;

  return {
    merchant: merchant || null,
    cnpj: cnpjAt ? DIGITS(cnpjAt[1]) : null,
    issued_on: issued ? `${issued[3]}-${issued[2]}-${issued[1]}` : null,
    total: total || null,
    payment: readPayment(text),
    key,
    items: items.slice(0, 150),
  };
}
