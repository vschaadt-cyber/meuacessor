/** Linha digitável de boleto bancário (47 dígitos): confere os dígitos e lê valor e vencimento. */
import { addDays } from "./home";

export interface Boleto {
  code: string;
  /** null = boleto sem valor fixo. */
  amount: number | null;
  dueDate: string | null;
}

function mod10(digits: string): number {
  let sum = 0;
  [...digits].reverse().forEach((d, i) => {
    const v = Number(d) * (i % 2 === 0 ? 2 : 1);
    sum += v > 9 ? v - 9 : v;
  });
  return (10 - (sum % 10)) % 10;
}

function mod11(digits: string): number {
  let sum = 0;
  [...digits].reverse().forEach((d, i) => (sum += Number(d) * (2 + (i % 8))));
  const dv = 11 - (sum % 11);
  return dv > 9 ? 1 : dv;
}

/** null = não é uma linha digitável válida. `today` resolve o fator, que recomeçou em 22/02/2025. */
export function parseBoleto(text: string, today: string): Boleto | null {
  const code = text.replace(/[\s.-]/g, "");
  if (!/^\d{47}$/.test(code)) return null;
  const fields = [code.slice(0, 10), code.slice(10, 21), code.slice(21, 32)];
  if (fields.some((f) => mod10(f.slice(0, -1)) !== Number(f.slice(-1))))
    return null;
  const tail = code.slice(33);
  const free = code.slice(4, 9) + code.slice(10, 20) + code.slice(21, 31);
  if (mod11(code.slice(0, 4) + tail + free) !== Number(code[32])) return null;

  const factor = Number(tail.slice(0, 4));
  const cents = Number(tail.slice(4));
  let dueDate: string | null = null;
  if (factor >= 1000) {
    const old = addDays("1997-10-07", factor);
    const renewed = addDays("2025-02-22", factor - 1000);
    const distance = (d: string) => Math.abs(Date.parse(d) - Date.parse(today));
    dueDate = distance(old) < distance(renewed) ? old : renewed;
  }
  return { code, amount: cents > 0 ? cents / 100 : null, dueDate };
}
