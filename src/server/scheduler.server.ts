/**
 * Agendador diário dentro do app (sem cron externo). A cada 15 minutos verifica se é hora
 * de sincronizar o banco; fin_job_runs garante uma execução por dia, mesmo com reinícios.
 * Nenhum erro daqui pode derrubar o processo, e o log nunca leva mensagens de erro
 * (podem conter resposta do banco).
 */
import { localHour, todayLocal } from "@/core/budget/time";
import { db, type Sql } from "./db.server";
import { loadSettings } from "./budget-data.server";
import { refreshBudget } from "./budget-notices.server";
import { runBankSync, SyncBusyError } from "./pierre.server";
import { missingConfig } from "./gsync/auth.server";
import { addNotice, syncGoogle } from "./gsync/sync.server";

export const TICK_MS = 15 * 60 * 1000;
const FIRST_TICK_MS = 10_000;
const JOB = "bank_sync";
const MAX_ATTEMPTS = 3;

type SchedulerGlobal = typeof globalThis & { __acessorScheduler?: boolean };

export type TickResult =
  | "no_key"
  | "no_user"
  | "disabled"
  | "too_early"
  | "not_due"
  | "busy"
  | "ok"
  | "failed";

const errorTag = (e: unknown) => {
  if (!(e instanceof Error)) return "erro";
  const code = (e as { code?: unknown }).code;
  return typeof code === "string" ? `${e.name} ${code}` : e.name;
};

/**
 * A chave da Pierre é uma só (do dono): sincronizar para outro usuário copiaria o banco dele.
 * Dono = quem já sincronizou por último; sem histórico, o único usuário do app.
 */
async function bankOwner(sql: Sql): Promise<string | null> {
  const [last] = await sql`
    SELECT user_id FROM pluggy_sync_runs WHERE ok ORDER BY started_at DESC LIMIT 1`;
  if (last) return last.user_id as string;
  const users = await sql`SELECT id FROM users LIMIT 2`;
  return users.length === 1 ? (users[0].id as string) : null;
}

export async function schedulerTick(
  sql: Sql,
  now: Date = new Date(),
): Promise<TickResult> {
  if (!process.env.PIERRE_API_KEY) return "no_key";
  const userId = await bankOwner(sql);
  if (!userId) return "no_user";
  const settings = await loadSettings(sql, userId);
  if (!settings.sync_enabled) return "disabled";
  if (localHour(now) < settings.sync_hour) return "too_early";

  const day = todayLocal(now);
  // Reserva o dia em um único comando: só um processo consegue.
  const [slot] = await sql`
    INSERT INTO fin_job_runs (user_id, job, run_date) VALUES (${userId}, ${JOB}, ${day})
    ON CONFLICT (user_id, job, run_date) DO UPDATE
      SET attempts = fin_job_runs.attempts + 1, started_at = now(), finished_at = NULL, ok = NULL
      WHERE fin_job_runs.ok IS NOT TRUE AND fin_job_runs.attempts < ${MAX_ATTEMPTS}
        AND fin_job_runs.started_at < now() - interval '1 hour'
    RETURNING attempts`;
  if (!slot) return "not_due";

  const finish = (ok: boolean) => sql`
    UPDATE fin_job_runs SET ok = ${ok}, finished_at = now()
    WHERE user_id = ${userId} AND job = ${JOB} AND run_date = ${day}`;

  try {
    await runBankSync(sql, userId, { refresh: true });
  } catch (e) {
    if (e instanceof SyncBusyError) {
      // Há uma sincronização manual rodando: devolve a tentativa e vê no próximo tique.
      await sql`
        UPDATE fin_job_runs SET attempts = attempts - 1, ok = false, finished_at = now(),
               started_at = now() - interval '61 minutes'
        WHERE user_id = ${userId} AND job = ${JOB} AND run_date = ${day}`;
      return "busy";
    }
    await finish(false);
    console.error(
      `[agendador] sincronização falhou (tentativa ${slot.attempts}/${MAX_ATTEMPTS}): ${errorTag(e)}`,
    );
    if (slot.attempts >= MAX_ATTEMPTS) {
      // ON CONFLICT sem alvo: cobre a chave do dia e o índice de um único aviso aberto.
      await sql`
        INSERT INTO fin_notices (user_id, kind, dedupe_key, title, body, data)
        VALUES (${userId}, 'sync_failed', ${"sync:" + day}, 'A sincronização com o banco falhou',
                'Não foi possível atualizar seus dados hoje. Tente sincronizar manualmente.',
                ${sql.json({ date: day })})
        ON CONFLICT DO NOTHING`;
    }
    return "failed";
  }

  await finish(true);
  // Poupança e avisos (inclusive resolver o de falha).
  try {
    await refreshBudget(sql, userId);
  } catch (e) {
    console.error(`[agendador] atualização dos avisos falhou: ${errorTag(e)}`);
  }
  return "ok";
}

/** Agenda e Drive uma vez por dia, depois do banco. Avisa só na 3ª falha. */
export async function googleTick(sql: Sql, now: Date = new Date()): Promise<void> {
  if (missingConfig().length) return;
  const day = todayLocal(now);
  const users = await sql`SELECT user_id FROM google_connections WHERE status = 'connected'`;
  for (const { user_id: userId } of users) {
    const settings = await loadSettings(sql, userId);
    if (localHour(now) < settings.sync_hour) continue;
    const [slot] = await sql`
      INSERT INTO fin_job_runs (user_id, job, run_date) VALUES (${userId}, 'google_sync', ${day})
      ON CONFLICT (user_id, job, run_date) DO UPDATE
        SET attempts = fin_job_runs.attempts + 1, started_at = now(), finished_at = NULL, ok = NULL
        WHERE fin_job_runs.ok IS NOT TRUE AND fin_job_runs.attempts < ${MAX_ATTEMPTS}
          AND fin_job_runs.started_at < now() - interval '1 hour'
      RETURNING attempts`;
    if (!slot) continue;
    const result = await syncGoogle(sql, userId);
    await sql`
      UPDATE fin_job_runs SET ok = ${result !== "failed"}, finished_at = now()
      WHERE user_id = ${userId} AND job = 'google_sync' AND run_date = ${day}`;
    if (result === "failed" && slot.attempts >= MAX_ATTEMPTS) {
      await addNotice(
        sql,
        userId,
        `google:${day}`,
        "A Agenda e o Drive não atualizaram",
        "Tente em Minha conta, no botão Atualizar agora.",
      );
    }
  }
}

/** Inicia uma única vez por processo. Não faz nada em teste, build ou sem banco. */
export function startScheduler(): void {
  const g = globalThis as SchedulerGlobal;
  if (g.__acessorScheduler) return;
  if (process.env.NODE_ENV === "test" || process.env.VITEST) return;
  if (process.env.npm_lifecycle_event === "build" || !process.env.DATABASE_URL)
    return;
  g.__acessorScheduler = true;

  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      // Falha do banco não impede o Google, e vice-versa.
      await schedulerTick(db()).catch((e) => console.error(`[agendador] erro no tique: ${errorTag(e)}`));
      await googleTick(db());
    } catch (e) {
      console.error(`[agendador] erro no tique: ${errorTag(e)}`);
    } finally {
      running = false;
    }
  };
  // unref: o agendador não segura o desligamento do servidor.
  setTimeout(() => void tick(), FIRST_TICK_MS).unref();
  setInterval(() => void tick(), TICK_MS).unref();
  console.log("[agendador] iniciado");
}
