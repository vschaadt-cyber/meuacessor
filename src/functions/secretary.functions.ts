/** Tela Secretária. */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AREAS, KINDS, type LifeItem } from "@/core/secretary/agenda";
import { requireAuth } from "@/server/middleware";

const date = z
  .string()
  .date("Data inválida")
  .regex(/^20\d\d-/, "Confira o ano da data")
  .nullable();
const time = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora inválida")
  .nullable();
const fields = z.object({
  kind: z.enum(KINDS),
  title: z.string().trim().min(1, "Escreva o título").max(120),
  detail: z.string().max(500),
  person: z.string().max(80),
  area: z.enum(AREAS),
  due_on: date,
  due_time: time,
});
export type LifeFields = z.infer<typeof fields>;

/** A mensagem do primeiro problema, em vez do JSON do zod, porque a tela mostra o erro. */
const valid =
  <T extends z.ZodTypeAny>(schema: T) =>
  (input: z.input<T>): z.output<T> => {
    const r = schema.safeParse(input);
    if (!r.success)
      throw new Error(r.error.issues[0]?.message ?? "Dados inválidos");
    return r.data;
  };

export const getLifeItems = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<LifeItem[]> => {
    const { listLifeItems } = await import("@/server/secretary.server");
    return listLifeItems(context.sql, context.userId);
  });

export const createLifeItem = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator(valid(fields))
  .handler(async ({ context: { sql, userId }, data }) => {
    const { addLifeItem } = await import("@/server/secretary.server");
    const { lockUser } = await import("@/server/receipts.server");
    return sql.begin(async (tx) => {
      await lockUser(tx as never, userId);
      return addLifeItem(tx as never, userId, { ...data, origin: "manual" });
    });
  });

const patch = fields.partial().extend({
  id: z.string().uuid(),
  status: z.enum(["open", "done", "dismissed"]).optional(),
});

export const patchLifeItem = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator(valid(patch))
  .handler(async ({ context: { sql, userId }, data: { id, ...rest } }) => {
    const { updateLifeItem } = await import("@/server/secretary.server");
    const { lockUser } = await import("@/server/receipts.server");
    await sql.begin(async (tx) => {
      await lockUser(tx as never, userId);
      await updateLifeItem(tx as never, userId, id, rest, false);
    });
    return { ok: true };
  });

export const deleteReminder = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((i: { id: string }) =>
    z.object({ id: z.string().uuid() }).parse(i),
  )
  .handler(async ({ context: { sql, userId }, data }) => {
    const { removeReminder } = await import("@/server/secretary.server");
    const { lockUser } = await import("@/server/receipts.server");
    await sql.begin(async (tx) => {
      await lockUser(tx as never, userId);
      await removeReminder(tx as never, userId, data.id);
    });
    return { ok: true };
  });
