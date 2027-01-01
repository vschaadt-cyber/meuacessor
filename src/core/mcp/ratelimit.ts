/** Janela deslizante em memória (o app roda em um processo só). */
export function createLimiter(now: () => number = Date.now) {
  const hits = new Map<string, number[]>();
  return {
    /** Conta a tentativa e diz se passou; se não, em quantos segundos tentar de novo. */
    take(
      key: string,
      max: number,
      windowMs: number,
    ): { ok: true } | { ok: false; retryAfter: number } {
      const t = now();
      const list = (hits.get(key) ?? []).filter((x) => x > t - windowMs);
      if (list.length >= max) {
        hits.set(key, list);
        return {
          ok: false,
          retryAfter: Math.max(1, Math.ceil((list[0] + windowMs - t) / 1000)),
        };
      }
      list.push(t);
      hits.delete(key); // reinsere: o descarte abaixo tira a chave parada há mais tempo
      hits.set(key, list);
      // Não deixa o mapa crescer sem fim com chaves (IPs) antigas.
      if (hits.size > 5000) hits.delete(hits.keys().next().value!);
      return { ok: true };
    },
    /** Devolve a última tentativa contada (ex.: a senha estava certa). */
    refund: (key: string) => void hits.get(key)?.pop(),
    reset: () => hits.clear(),
  };
}
