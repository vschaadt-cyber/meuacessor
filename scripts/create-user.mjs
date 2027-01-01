// Cria (ou troca a senha de) um usuário.
// Uso: DATABASE_URL=... node scripts/create-user.mjs email@exemplo.com "Nome"
// A senha é pedida no terminal (ou lida de ACESSOR_PASSWORD).
import { randomBytes, scrypt as scryptCb } from "node:crypto";
import { promisify } from "node:util";
import { createInterface } from "node:readline/promises";
import postgres from "postgres";

const scrypt = promisify(scryptCb);
const [email, name] = process.argv.slice(2);
if (!email || !process.env.DATABASE_URL) {
  console.error('Uso: DATABASE_URL=... node scripts/create-user.mjs email "Nome"');
  process.exit(1);
}

let password = process.env.ACESSOR_PASSWORD;
if (!password) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  password = await rl.question("Senha (mínimo 10 caracteres): ");
  rl.close();
}
if (!password || password.length < 10) {
  console.error("Senha muito curta.");
  process.exit(1);
}

const salt = randomBytes(16);
const hash = await scrypt(password, salt, 64);
const passwordHash = `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;

const sql = postgres(process.env.DATABASE_URL, { max: 1 });
const [user] = await sql`
  INSERT INTO users (email, name, password_hash)
  VALUES (${email.trim().toLowerCase()}, ${name ?? null}, ${passwordHash})
  ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, name = COALESCE(EXCLUDED.name, users.name)
  RETURNING id, email`;
// Senha redefinida: derruba sessões, aparelhos conhecidos e o acesso do Claude.
await sql.begin(async (tx) => {
  await tx`DELETE FROM sessions WHERE user_id = ${user.id}`;
  await tx`DELETE FROM login_devices WHERE user_id = ${user.id}`;
  await tx`UPDATE mcp_grants SET revoked_at = now() WHERE user_id = ${user.id} AND revoked_at IS NULL`;
  await tx`DELETE FROM mcp_tokens WHERE grant_id IN (SELECT id FROM mcp_grants WHERE user_id = ${user.id})`;
  await tx`DELETE FROM mcp_codes WHERE grant_id IN (SELECT id FROM mcp_grants WHERE user_id = ${user.id})`;
  await tx`DELETE FROM mcp_auth_requests WHERE user_id = ${user.id}`;
  await tx`DELETE FROM mcp_registration WHERE user_id = ${user.id}`;
});
console.log(`✓ Usuário ${user.email} pronto.`);
await sql.end();
