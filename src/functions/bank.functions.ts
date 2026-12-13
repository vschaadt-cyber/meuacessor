import { createServerFn } from "@tanstack/react-start";
import { requireAuth } from "@/server/middleware";

/** Sincroniza contas, transações e faturas do banco (via Pierre Finance). */
export const syncBank = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((input: { refresh?: boolean } | undefined) => input ?? {})
  .handler(async ({ context, data }) => {
    const { runBankSync } = await import("@/server/pierre.server");
    return runBankSync(context.sql, context.userId, { refresh: data.refresh });
  });
