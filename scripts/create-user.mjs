// Cria (ou troca a senha de) um usuário.
// Uso: DATABASE_URL=... node scripts/create-user.mjs email@exemplo.com "Nome"
// A senha é pedida no terminal (ou lida de ACESSOR_PASSWORD).
import { randomBytes, scrypt as scryptCb } from "node:crypto";
import { promisify } from "node:util";
import { createInterface } from "node:readline/promises";
import postgres from "postgres";
import { decryptToken, revokeToken } from "./google-token.mjs";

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
// Senha redefinida: revoga o Google (melhor esforço; o token é apagado abaixo de qualquer jeito).
const [google] = await sql`
  SELECT refresh_token_enc FROM google_connections
  WHERE user_id = ${user.id} AND refresh_token_enc IS NOT NULL`;
if (google) {
  let revoked = false;
  try {
    revoked = await revokeToken(decryptToken(google.refresh_token_enc, user.id));
  } catch {
    // sem a chave certa não dá para ler o token
  }
  if (!revoked)
    console.warn("Aviso: remova o acesso também em https://myaccount.google.com/connections");
}
// Derruba sessões, aparelhos conhecidos, o acesso do Claude e o do Google.
await sql.begin(async (tx) => {
  await tx`DELETE FROM sessions WHERE user_id = ${user.id}`;
  await tx`DELETE FROM login_devices WHERE user_id = ${user.id}`;
  await tx`UPDATE mcp_grants SET revoked_at = now() WHERE user_id = ${user.id} AND revoked_at IS NULL`;
  await tx`DELETE FROM mcp_tokens WHERE grant_id IN (SELECT id FROM mcp_grants WHERE user_id = ${user.id})`;
  await tx`DELETE FROM mcp_codes WHERE grant_id IN (SELECT id FROM mcp_grants WHERE user_id = ${user.id})`;
  await tx`DELETE FROM mcp_auth_requests WHERE user_id = ${user.id}`;
  await tx`DELETE FROM mcp_registration WHERE user_id = ${user.id}`;
  await tx`UPDATE google_connections SET refresh_token_enc = NULL, status = 'disconnected'
           WHERE user_id = ${user.id}`;
  await tx`DELETE FROM google_oauth_states WHERE user_id = ${user.id}`;
  await tx`UPDATE fin_notices SET resolved_at = now()
           WHERE user_id = ${user.id} AND kind = 'google_failed' AND resolved_at IS NULL`;
});
console.log(`✓ Usuário ${user.email} pronto.`);
await sql.end();
