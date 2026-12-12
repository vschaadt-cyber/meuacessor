import { createFileRoute } from "@tanstack/react-router";

function redirect(location: string, cookies: string[] = []): Response {
  const headers = new Headers({ Location: location });
  for (const c of cookies) headers.append("Set-Cookie", c);
  return new Response(null, { status: 302, headers });
}

/** Volta do Google: confere o "state", troca o código e abre a sessão. */
export const Route = createFileRoute("/auth/google/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { googleEnabled, googleAuthFinish, GOOGLE_STATE_COOKIE } = await import("@/server/google.server");
        const { newSession, sessionCookieHeader } = await import("@/server/auth.server");
        const clearState = `${GOOGLE_STATE_COOKIE}=; Path=/auth/google; HttpOnly; Max-Age=0`;
        const fail = (msg: string) => redirect(`/login?error=${encodeURIComponent(msg)}`, [clearState]);

        if (!googleEnabled()) return fail("Login com Google não está configurado.");
        const url = new URL(request.url);
        const code = url.searchParams.get("code");
        const state = url.searchParams.get("state");
        const cookieState = (request.headers.get("cookie") ?? "")
          .split(";")
          .map((c) => c.trim())
          .find((c) => c.startsWith(`${GOOGLE_STATE_COOKIE}=`))
          ?.slice(GOOGLE_STATE_COOKIE.length + 1);
        if (!code || !state || !cookieState || state !== cookieState) return fail("Login com Google expirou. Tente de novo.");

        const result = await googleAuthFinish(code);
        if ("error" in result) return fail(result.error);
        const { token, expires } = await newSession(result.userId);
        return redirect("/", [clearState, sessionCookieHeader(token, expires)]);
      },
    },
  },
});
