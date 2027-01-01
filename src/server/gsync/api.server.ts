/** Chamadas à Calendar API v3 e à Drive API v3. Nunca cria permissões: tudo fica privado. */
import { randomBytes } from "node:crypto";
import { timeout } from "./auth.server";

export const CALENDAR = "https://www.googleapis.com/calendar/v3";
export const DRIVE = "https://www.googleapis.com/drive/v3";
export const DRIVE_UPLOAD = "https://www.googleapis.com/upload/drive/v3";
export const FOLDER_MIME = "application/vnd.google-apps.folder";

/** A mensagem leva só o status: o corpo da resposta não vai para log. */
export class GoogleError extends Error {
  constructor(public status: number) {
    super(`Google respondeu ${status}`);
    this.name = "GoogleError";
  }
}

export const gone = (e: unknown) =>
  e instanceof GoogleError && (e.status === 404 || e.status === 410);

export function googleClient(token: string) {
  async function request<T>(
    method: string,
    url: string,
    body?: BodyInit,
    type?: string,
  ): Promise<T> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
    };
    if (type) headers["Content-Type"] = type;
    const res = await fetch(url, { method, headers, body, signal: timeout() });
    if (!res.ok) throw new GoogleError(res.status);
    return (res.status === 204 ? undefined : await res.json()) as T;
  }
  return {
    json: <T>(method: string, url: string, body?: unknown) =>
      request<T>(
        method,
        url,
        body === undefined ? undefined : JSON.stringify(body),
        body === undefined ? undefined : "application/json",
      ),
    /** Metadados + conteúdo em um pedido (uploadType=multipart). */
    upload(
      method: "POST" | "PATCH",
      url: string,
      metadata: object,
      mime: string,
      bytes: Uint8Array,
    ) {
      const boundary = `acessor-${randomBytes(12).toString("hex")}`;
      const head =
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
        `${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`;
      const body = Buffer.concat([
        Buffer.from(head),
        bytes,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]);
      return request<{ id: string }>(
        method,
        `${url}?uploadType=multipart&fields=id`,
        body,
        `multipart/related; boundary=${boundary}`,
      );
    },
  };
}
export type GoogleClient = ReturnType<typeof googleClient>;
