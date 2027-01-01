/** Chave de acesso da NFC-e/NF-e (44 dígitos), digitada ou tirada do QR code. Puro. */

export interface AccessKey {
  key: string;
  /** AAAA-MM da emissão. */
  month: string;
  cnpj: string;
  number: number;
}

/** Dígito verificador: módulo 11 com pesos 2 a 9, da direita para a esquerda. */
function checkDigit(first43: string): number {
  let sum = 0;
  for (let i = 0; i < 43; i++) sum += Number(first43[42 - i]) * (2 + (i % 8));
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}

/** Aceita a chave com espaços ou o endereço do QR code. null = chave errada (ex.: dígito mal lido). */
export function parseAccessKey(input: string): AccessKey | null {
  const fromQr = /(?:[?&]p=|chNFe=)(\d{44})(?!\d)/i.exec(
    input.replace(/%7c/gi, "|"),
  )?.[1];
  const key = fromQr ?? input.replace(/[\s.-]/g, "");
  if (!/^\d{44}$/.test(key)) return null;
  const month = Number(key.slice(4, 6));
  if (month < 1 || month > 12) return null;
  if (!["55", "65"].includes(key.slice(20, 22))) return null;
  if (checkDigit(key.slice(0, 43)) !== Number(key[43])) return null;
  return {
    key,
    month: `20${key.slice(2, 4)}-${key.slice(4, 6)}`,
    cnpj: key.slice(6, 20),
    number: Number(key.slice(25, 34)),
  };
}
