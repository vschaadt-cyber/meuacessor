import postgres from "postgres";

/**
 * Conexão única com o PostgreSQL. Todo acesso a dados passa por aqui,
 * com SQL escrito à mão (sem ORM, sem Supabase).
 */
let client: postgres.Sql | undefined;

export function db(): postgres.Sql {
  if (!client) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL não configurada");
    client = postgres(url, {
      max: 10,
      // fecha conexões paradas, para o processo encerrar quando o contêiner for parado
      idle_timeout: 20,
      // numeric volta como string por padrão; convertemos para number.
      types: {
        numeric: {
          to: 1700,
          from: [1700],
          serialize: (v: number) => String(v),
          parse: (v: string) => Number(v),
        },
        // date volta como "AAAA-MM-DD" (igual ao que o app sempre usou).
        date: {
          to: 1082,
          from: [1082],
          serialize: (v: string) => v,
          parse: (v: string) => v,
        },
        // timestamptz volta como texto ISO.
        timestamptz: {
          to: 1184,
          from: [1184],
          serialize: (v: string | Date) =>
            v instanceof Date ? v.toISOString() : v,
          parse: (v: string) => new Date(v).toISOString(),
        },
      },
    });
  }
  return client;
}

export type Sql = postgres.Sql;

/** Remove chaves `undefined` (o SQL gravaria NULL nelas). */
export function defined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined),
  ) as Partial<T>;
}
