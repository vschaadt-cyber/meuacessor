/** Comprovante ou boleto enviado pelo app: vai direto para o Drive, nada fica no servidor. */
import { loadMonthBills } from "../bills.server";
import type { Sql } from "../db.server";
import { googleClient } from "./api.server";
import { accessToken, missingConfig, RevokedError } from "./auth.server";
import { putFile, sha } from "./drive.server";
import { errorTag } from "./sync.server";

export const MAX_UPLOAD = 5 * 1024 * 1024; // limite recomendado para uploadType=multipart

/** Tipo pelo conteúdo, não pelo que o aparelho declarou. */
export function sniff(b: Uint8Array): { mime: string; ext: string } | null {
  const text = (from: number, to: number) =>
    Buffer.from(b.subarray(from, to)).toString("latin1");
  if (text(0, 5) === "%PDF-") return { mime: "application/pdf", ext: "pdf" };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff)
    return { mime: "image/jpeg", ext: "jpg" };
  if (text(1, 4) === "PNG" && b[0] === 0x89)
    return { mime: "image/png", ext: "png" };
  if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP")
    return { mime: "image/webp", ext: "webp" };
  if (text(4, 8) === "ftyp" && /^(heic|heix|mif1|heif)/.test(text(8, 12)))
    return { mime: "image/heic", ext: "heic" };
  return null;
}

export async function attachToBill(
  sql: Sql,
  userId: string,
  input: {
    kind: "fatura" | "recorrente";
    ref_id: string;
    month: string;
    bytes: Uint8Array;
  },
): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
  const fail = (error: string) => ({ ok: false as const, error });
  if (input.bytes.length === 0 || input.bytes.length > MAX_UPLOAD)
    return fail("O arquivo precisa ter até 5 MB.");
  const type = sniff(input.bytes);
  if (!type) return fail("Envie uma foto ou um PDF.");
  const bill = (await loadMonthBills(sql, userId, input.month)).find(
    (b) => b.kind === input.kind && b.ref_id === input.ref_id,
  );
  if (!bill) return fail("Conta não encontrada.");
  const [conn] = await sql`
    SELECT refresh_token_enc FROM google_connections WHERE user_id = ${userId} AND status = 'connected'`;
  if (missingConfig().length || !conn?.refresh_token_enc)
    return fail("Conecte o Google em Minha conta.");

  const label = bill.paid ? "Comprovante" : "Boleto";
  const clean = bill.description.replace(/[\\/\p{Cc}]/gu, " ").slice(0, 80);
  const name = `${label} - ${clean} - ${bill.due_date ?? input.month}.${type.ext}`;
  try {
    const g = googleClient(await accessToken(userId, conn.refresh_token_enc));
    // Mesmo arquivo na mesma conta não duplica.
    await putFile(sql, userId, g, {
      key: `up:${sha(`${input.kind}:${input.ref_id}:${input.month}:${sha(input.bytes)}`)}`,
      month: input.month,
      name,
      mime: type.mime,
      bytes: input.bytes,
    });
    return { ok: true, name };
  } catch (e) {
    if (e instanceof RevokedError)
      return fail("O acesso ao Google caiu. Reconecte em Minha conta.");
    console.error(`[google] envio de arquivo falhou: ${errorTag(e)}`);
    return fail("Não foi possível enviar para o Drive. Tente de novo.");
  }
}
