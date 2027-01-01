import { createFileRoute } from "@tanstack/react-router";

/** Início do login com Google: guarda o "state" num cookie e manda para o Google. */
export const Route = createFileRoute("/auth/google/")({
  server: {
    handlers: {
      GET: async () => {
        const { googleEnabled, googleAuthStart, GOOGLE_STATE_COOKIE } = await import("@/server/google.server");
        // Response.redirect exige URL completa; o cabeçalho Location aceita caminho relativo.
        if (!googleEnabled()) {
          const msg = encodeURIComponent("Login com Google não está configurado.");
          return new Response(null, { status: 302, headers: { Location: `/login?error=${msg}` } });
        }
        const { url, state } = googleAuthStart();
        const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
        return new Response(null, {
          status: 302,
          headers: {
            Location: url,
            "Set-Cookie": `${GOOGLE_STATE_COOKIE}=${state}; Path=/auth/google; HttpOnly; SameSite=Lax; Max-Age=600${secure}`,
          },
        });
      },
    },
  },
});
