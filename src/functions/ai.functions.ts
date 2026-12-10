import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth } from "@/server/middleware";
import {
  askAi,
  classifyMany,
  classifyOne,
  pendingEntryIds,
  MODEL,
  type AiSuggestion,
} from "@/server/ai-classify.server";

export type { AiSuggestion };

/** Sugere estabelecimento/categoria para um texto livre, sem gravar nada. */
export const suggestClassification = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((input: unknown) =>
    z
      .object({ description: z.string().min(1), amount: z.number() })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const suggestion = await askAi(data.description, data.amount, "");
    return { model: MODEL, suggestion };
  });

/** Classifica UM lançamento do usuário autenticado, respeitando campos editados manualmente. */
export const classifyEntry = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((input: unknown) =>
    z.object({ id: z.string().uuid() }).parse(input),
  )
  .handler(async ({ context, data }) => {
    const { sql, userId } = context;
    return classifyOne(sql, userId, data.id);
  });

/** Ação administrativa explícita: classifica os pendentes já existentes (lote pequeno). */
export const classifyPending = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((input: unknown) =>
    z
      .object({ limit: z.number().min(1).max(100).optional() })
      .parse(input ?? {}),
  )
  .handler(async ({ context, data }) => {
    const { sql, userId } = context;
    const ids = await pendingEntryIds(sql, userId, data.limit ?? 40);
    const res = await classifyMany(sql, userId, ids, data.limit ?? 40);
    return { ...res, total: ids.length };
  });
