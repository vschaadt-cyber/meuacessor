import { createFileRoute } from "@tanstack/react-router";

/** Volta da autorização de Agenda e Drive (não é o login). */
export const Route = createFileRoute("/auth/google/agenda")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { handleGoogleCallback } =
          await import("@/server/gsync/callback.server");
        return handleGoogleCallback(request);
      },
    },
  },
});
