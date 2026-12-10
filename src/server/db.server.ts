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
      // numeric volta como string por padrão; convertemos para number.
      types: {
        numeric: {
          to: 1700,
          from: [1700],
          serialize: (v: number) => String(v),
          parse: (v: string) => Number(v),
        },
      },
      transform: { undefined: null },
    });
  }
  return client;
}

export type Sql = postgres.Sql;
