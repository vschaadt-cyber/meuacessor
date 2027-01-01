/** Pasta Meu Acessor/ano/mês, planilha do fechamento e anexos. */
import { createHash } from "node:crypto";
import type { Sql } from "../db.server";
import {
  DRIVE,
  DRIVE_UPLOAD,
  FOLDER_MIME,
  gone,
  type GoogleClient,
} from "./api.server";
import { getItem, putItem } from "./items.server";

export const sha = (data: string | Uint8Array) =>
  createHash("sha256").update(data).digest("hex");

async function alive(g: GoogleClient, id: string): Promise<boolean> {
  try {
    const f = await g.json<{ trashed?: boolean }>(
      "GET",
      `${DRIVE}/files/${id}?fields=id,trashed`,
    );
    return !f.trashed;
  } catch (e) {
    if (gone(e)) return false;
    throw e;
  }
}

/** Procura pela marca do app (vale mesmo se o mapa no banco se perdeu). */
async function findByMark(
  g: GoogleClient,
  mark: string,
): Promise<string | null> {
  const q = `appProperties has { key='maKey' and value='${mark}' } and trashed=false`;
  const res = await g.json<{ files?: { id: string }[] }>(
    "GET",
    `${DRIVE}/files?q=${encodeURIComponent(q)}&fields=files(id)`,
  );
  return res.files?.[0]?.id ?? null;
}

async function folder(
  sql: Sql,
  userId: string,
  g: GoogleClient,
  key: string,
  name: string,
  parent?: string,
): Promise<string> {
  const known = await getItem(sql, userId, key);
  if (known && (await alive(g, known.google_id))) return known.google_id;
  const id =
    (await findByMark(g, key)) ??
    (
      await g.json<{ id: string }>("POST", `${DRIVE}/files?fields=id`, {
        name,
        mimeType: FOLDER_MIME,
        parents: parent ? [parent] : undefined,
        appProperties: { maKey: key },
      })
    ).id;
  await putItem(sql, userId, key, id);
  return id;
}

export async function monthFolder(
  sql: Sql,
  userId: string,
  g: GoogleClient,
  month: string,
) {
  const [year, m] = month.split("-");
  const root = await folder(sql, userId, g, "folder", "Meu Acessor");
  const y = await folder(sql, userId, g, `folder:${year}`, year, root);
  return folder(sql, userId, g, `folder:${month}`, m, y);
}

/**
 * Uma gravação por usuário de cada vez: sem isso, envios simultâneos criam pastas repetidas.
 * Em memória porque o app roda em um processo só (como os limites de tentativas).
 */
const queue = new Map<string, Promise<unknown>>();
function locked<T>(userId: string, work: () => Promise<T>): Promise<T> {
  const run = (queue.get(userId) ?? Promise.resolve()).then(work);
  const tail = run.catch(() => {});
  queue.set(userId, tail);
  void tail.then(() => queue.get(userId) === tail && queue.delete(userId));
  return run;
}

type DriveFile = {
  key: string;
  month: string;
  name: string;
  mime: string;
  bytes: Uint8Array;
};

/** Cria o arquivo, ou atualiza o conteúdo do mesmo se mudou. */
export const putFile = (
  sql: Sql,
  userId: string,
  g: GoogleClient,
  file: DriveFile,
) => locked(userId, () => write(sql, userId, g, file));

async function write(
  sql: Sql,
  userId: string,
  g: GoogleClient,
  file: DriveFile,
): Promise<"created" | "updated" | "unchanged"> {
  const hash = sha(file.bytes);
  const known = await getItem(sql, userId, file.key);
  const existing =
    known && (await alive(g, known.google_id))
      ? known.google_id
      : await findByMark(g, file.key);
  if (existing && known?.hash === hash && known.google_id === existing)
    return "unchanged";
  if (existing) {
    await g.upload(
      "PATCH",
      `${DRIVE_UPLOAD}/files/${existing}`,
      {},
      file.mime,
      file.bytes,
    );
    await putItem(sql, userId, file.key, existing, hash, file.month);
    return "updated";
  }
  const parent = await monthFolder(sql, userId, g, file.month);
  const { id } = await g.upload(
    "POST",
    `${DRIVE_UPLOAD}/files`,
    { name: file.name, parents: [parent], appProperties: { maKey: file.key } },
    file.mime,
    file.bytes,
  );
  await putItem(sql, userId, file.key, id, hash, file.month);
  return "created";
}
