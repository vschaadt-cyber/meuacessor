import { createFileRoute } from "@tanstack/react-router";

/** Início do login com Google: guarda o "state" num cookie e manda para o Google. */
export const Route = createFileRoute("/auth/google/")({
  server: {
    handlers: {
      GET: async () => {
        const { googleEnabled, googleAuthStart, GOOGLE_STATE_COOKIE } = await import("@/server/google.server");
        if (!googleEnabled()) return Response.redirect("/login?error=google", 302);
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
