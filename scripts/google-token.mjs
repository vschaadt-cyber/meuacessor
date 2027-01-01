// Cifragem e revogação do refresh token do Google. JavaScript puro, sem dependências: é usado
// pelo app (empacotado) e pelo scripts/create-user.mjs, que roda na imagem sem o build TS.
import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from "node:crypto";

const REVOKE_URL = "https://oauth2.googleapis.com/revoke";

const key = () => {
  const secret = process.env.GOOGLE_TOKEN_KEY;
  if (!secret) throw new Error("GOOGLE_TOKEN_KEY ausente");
  return Buffer.from(
    hkdfSync("sha256", secret, "meuacessor", "google-refresh-token", 32),
  );
};

/** O id do usuário entra como dado autenticado: o texto cifrado não serve em outra linha. */
export function encryptToken(token, userId) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(userId));
  const data = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  const parts = [iv, cipher.getAuthTag(), data].map((p) =>
    p.toString("base64url"),
  );
  return ["v1", ...parts].join(".");
}

export function decryptToken(value, userId) {
  const [version, iv, tag, data] = value.split(".");
  if (version !== "v1" || !iv || !tag || !data) throw new Error("formato");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key(),
    Buffer.from(iv, "base64url"),
    {
      authTagLength: 16,
    },
  );
  decipher.setAAD(Buffer.from(userId));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(data, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

/** Melhor esforço: false = o Google não confirmou. */
export async function revokeToken(token) {
  try {
    const res = await fetch(REVOKE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }),
      signal: AbortSignal.timeout(20_000),
    });
    // 400 = o token já não valia.
    return res.ok || res.status === 400;
  } catch {
    return false;
  }
}
