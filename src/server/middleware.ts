import { createMiddleware } from "@tanstack/react-start";

/**
 * Exige usuário logado em uma server function.
 * Entrega no contexto: `sql` (conexão) e `userId` — toda consulta deve filtrar por ele.
 */
export const requireAuth = createMiddleware({ type: "function" }).server(
  async ({ next }) => {
    const { currentUser } = await import("./auth.server");
    const { db } = await import("./db.server");
    const user = await currentUser();
    if (!user) throw new Error("Não autorizado: faça login novamente.");
    return next({ context: { sql: db(), userId: user.id, user } });
  },
);
