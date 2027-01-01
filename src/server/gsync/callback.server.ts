import { createHash } from "node:crypto";
import { SESSION_COOKIE } from "../auth.server";
import { db, type Sql } from "../db.server";
import { CALLBACK_PATH, finishConnect, STATE_COOKIE } from "./auth.server";
import { syncInBackground } from "./sync.server";

const cookie = (request: Request, name: string) =>
  (request.headers.get("cookie") ?? "")
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${name}=`))
    ?.slice(name.length + 1) ?? null;

export async function handleGoogleCallback(
  request: Request,
  sql: Sql = db(),
): Promise<Response> {
  const redirect = (location: string) =>
    new Response(null, {
      status: 302,
      headers: {
        Location: location,
        "Set-Cookie": `${STATE_COOKIE}=; Path=${CALLBACK_PATH}; HttpOnly; Max-Age=0`,
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    });

  const token = cookie(request, SESSION_COOKIE);
  const [session] = token
    ? await sql`SELECT user_id FROM sessions
        WHERE id = ${createHash("sha256").update(token).digest("hex")} AND expires_at > now()`
    : [];
  if (!session) return redirect("/login");

  const url = new URL(request.url);
  const result = await finishConnect(sql, {
    userId: session.user_id,
    code: url.searchParams.get("code"),
    state: url.searchParams.get("state"),
    cookieState: cookie(request, STATE_COOKIE),
  });
  if (result === "ok") syncInBackground(sql, session.user_id);
  return redirect(`/conta?google=${result}`);
}
