import { createServerFn } from "@tanstack/react-start";
import { requireAuth } from "@/server/middleware";

/** Sincroniza tudo da Pluggy para o usuário logado. */
export const syncPluggy = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .handler(async ({ context }) => {
    const { runPluggySync } = await import("@/server/pluggy.server");
    return runPluggySync(context.sql, context.userId);
  });
