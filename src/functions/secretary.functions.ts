/** Tela Secretária. */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AREAS, KINDS, type LifeItem } from "@/core/secretary/agenda";
import { requireAuth } from "@/server/middleware";

const date = z.string().date("Data inválida").nullable();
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

export const getLifeItems = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(async ({ context }): Promise<LifeItem[]> => {
    const { listLifeItems } = await import("@/server/secretary.server");
    return listLifeItems(context.sql, context.userId);
  });

export const createLifeItem = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((i: LifeFields) => fields.parse(i))
  .handler(async ({ context: { sql, userId }, data }) => {
    const { addLifeItem } = await import("@/server/secretary.server");
    const { lockUser } = await import("@/server/receipts.server");
    return sql.begin(async (tx) => {
      await lockUser(tx as never, userId);
      return addLifeItem(tx as never, userId, { ...data, origin: "manual" });
    });
  });

const patch = fields
  .partial()
  .extend({
    id: z.string().uuid(),
    status: z.enum(["open", "done", "dismissed"]).optional(),
  });

export const patchLifeItem = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((i: z.infer<typeof patch>) => patch.parse(i))
  .handler(async ({ context: { sql, userId }, data: { id, ...rest } }) => {
    const { updateLifeItem } = await import("@/server/secretary.server");
    const { lockUser } = await import("@/server/receipts.server");
    await sql.begin(async (tx) => {
      await lockUser(tx as never, userId);
      await updateLifeItem(tx as never, userId, id, rest);
    });
    return { ok: true };
  });

export const deleteReminder = createServerFn({ method: "POST" })
  .middleware([requireAuth])
  .inputValidator((i: { id: string }) =>
    z.object({ id: z.string().uuid() }).parse(i),
  )
  .handler(async ({ context, data }) => {
    const { removeReminder } = await import("@/server/secretary.server");
    await removeReminder(context.sql, context.userId, data.id);
    return { ok: true };
  });
