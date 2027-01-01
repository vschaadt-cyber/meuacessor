/**
 * Preenche a notinha a partir do QR code e da foto. A Receita de SC exige verificação humana
 * (Turnstile) na consulta do QR code, então o servidor não consulta: os dados vêm da foto.
 */
import { parseAccessKey } from "@/core/receipts/nfce";
import {
  parsePhotoAnswer,
  PHOTO_PROMPT,
  type PhotoReading,
} from "@/core/receipts/photo";
import { photoAiEnabled, askAboutImage } from "./ai.server";
import type { Sql } from "./db.server";

export interface PreparedReceipt {
  ok: boolean;
  message: string | null;
  key: string | null;
  /** Consulta pública da nota, para o dono abrir no navegador. */
  officialUrl: string | null;
  merchant: string | null;
  issued_on: string | null;
  total: number | null;
  payment: PhotoReading["payment"];
  category: string | null;
  entity: string | null;
  items: PhotoReading["items"];
}

function officialUrl(qr: string | null): string | null {
  if (!qr) return null;
  try {
    const u = new URL(qr);
    return u.protocol === "https:" && u.hostname.endsWith(".gov.br")
      ? u.href
      : null;
  } catch {
    return null;
  }
}

export async function prepare(
  sql: Sql,
  userId: string,
  input: { qr: string | null; photo?: string },
  ask: typeof askAboutImage = askAboutImage,
): Promise<PreparedReceipt> {
  let photo: PhotoReading | null = null;
  let message: string | null = null;
  if (input.photo && (photoAiEnabled() || ask !== askAboutImage)) {
    try {
      photo = parsePhotoAnswer(await ask(PHOTO_PROMPT, input.photo));
    } catch (e) {
      console.error(
        `[notas] leitura da foto falhou: ${e instanceof Error ? e.name : "erro"}`,
      );
    }
    if (!photo)
      message = "Não consegui ler a foto. Preencha os dados ou tente outra.";
  }
  // O QR code é exato; a chave lida da foto só vale se o dígito verificador bater.
  const key =
    (input.qr ? parseAccessKey(input.qr) : null) ??
    (photo?.key ? parseAccessKey(photo.key) : null);
  if (!key && input.qr && !photo)
    message = "Este QR code não é de uma nota fiscal.";

  // Mesma loja de uma nota anterior: repete nome, categoria e entidade.
  const [known] = key
    ? await sql<
        { merchant: string; category: string | null; entity: string | null }[]
      >`
        SELECT merchant, category, entity FROM fin_receipts
        WHERE user_id = ${userId} AND substr(access_key, 7, 14) = ${key.cnpj}
        ORDER BY created_at DESC LIMIT 1`
    : [];
  return {
    ok: !!(key || photo),
    message,
    key: key?.key ?? null,
    officialUrl: key ? officialUrl(input.qr) : null,
    merchant: known?.merchant ?? photo?.merchant ?? null,
    issued_on: photo?.issued_on ?? null,
    total: photo?.total ?? null,
    payment: photo?.payment ?? null,
    category: known?.category ?? null,
    entity: known?.entity ?? null,
    items: photo?.items ?? [],
  };
}
