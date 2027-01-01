// Aplica, em ordem, os arquivos db/migrations/*.sql que ainda não rodaram.
// Uso: DATABASE_URL=... node scripts/migrate.mjs
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { randomBytes, scrypt as scryptCb } from "node:crypto";
import { promisify } from "node:util";
import postgres from "postgres";

const scrypt = promisify(scryptCb);

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL não configurada");
  process.exit(1);
}
const sql = postgres(url, { max: 1, onnotice: () => {} });
const dir = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "db", "migrations");

try {
  await sql`CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`;
  const done = new Set((await sql`SELECT name FROM schema_migrations`).map((r) => r.name));
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  let count = 0;
  for (const file of files) {
    if (done.has(file)) continue;
    const body = await readFile(path.join(dir, file), "utf8");
    await sql
      .begin(async (tx) => {
        await tx.unsafe(body);
        await tx`INSERT INTO schema_migrations (name) VALUES (${file})`;
      })
      .catch((err) => {
        throw new Error(`arquivo ${file}: ${err.message}`);
      });
    console.log(`✓ ${file}`);
    count++;
  }
  console.log(count ? `${count} migração(ões) aplicada(s).` : "Banco já está atualizado.");

  // Primeiro usuário: criado só se o banco ainda não tem nenhum.
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (email && password) {
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM users`;
    if (n === 0) {
      const salt = randomBytes(16);
      const hash = await scrypt(password, salt, 64);
      await sql`INSERT INTO users (email, password_hash) VALUES (${email}, ${`scrypt$${salt.toString("base64")}$${hash.toString("base64")}`})`;
      console.log(`✓ Primeiro usuário criado: ${email}`);
    }
  }
} catch (err) {
  console.error("Falha na migração:", err.message);
  process.exitCode = 1;
} finally {
  await sql.end();
}
