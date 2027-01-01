/**
 * Limite de tentativas de senha. Um terceiro não pode prender o dono por muito tempo:
 * o limite por email tem janela curta (2 min) e aparelho que já entrou não passa por ele
 * nem pelo limite do IP.
 */
import type { createLimiter } from "../mcp/ratelimit";

type Limiter = ReturnType<typeof createLimiter>;

export const LOGIN_MAX = 10;
export const IP_WINDOW_MS = 15 * 60_000;
export const EMAIL_WINDOW_MS = 2 * 60_000;

/** A tentativa é contada antes de conferir a senha (pedidos em paralelo não furam o limite). */
export function reserveLogin(
  limiter: Limiter,
  who: { ip: string; email: string; device: string | null },
): { ok: true; success: () => void } | { ok: false; retryAfter: number } {
  const keys: [string, number][] = who.device
    ? [[`device:${who.device}`, IP_WINDOW_MS]]
    : [
        [`ip:${who.ip}`, IP_WINDOW_MS],
        [`email:${who.email}`, EMAIL_WINDOW_MS],
      ];
  const taken: string[] = [];
  for (const [key, window] of keys) {
    const gate = limiter.take(key, LOGIN_MAX, window);
    if (!gate.ok) {
      taken.forEach((k) => limiter.refund(k));
      return gate;
    }
    taken.push(key);
  }
  return { ok: true, success: () => taken.forEach((k) => limiter.refund(k)) };
}

/** Atrás do Traefik, só o último endereço do X-Forwarded-For (o que ele acrescentou) vale. */
export const clientIpFrom = (forwardedFor: string | null | undefined) =>
  forwardedFor?.split(",").pop()?.trim() || "local";
