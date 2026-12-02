// Encrypts small secrets (a client's storage access keys) before they go in the database. AES-256-GCM, so a changed or
// truncated value is detected rather than decrypted to nonsense. The key (ENCRYPTION_KEY) lives outside the database:
// a copy of the database alone reveals nothing, and losing the key means the secrets must be entered again.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const VERSION = "v1";

export class MissingKeyError extends Error {
  constructor() {
    super("ENCRYPTION_KEY is not set (at least 16 characters). Add it to the server settings before saving storage keys.");
  }
}

/** Any string of 16+ characters becomes a 32-byte key. Use a long random one: `openssl rand -base64 32`. */
export function deriveKey(secret: string | undefined): Buffer {
  if (!secret || secret.length < 16) throw new MissingKeyError();
  return createHash("sha256").update(secret).digest();
}

export const encryptionKey = (): Buffer => deriveKey(process.env.ENCRYPTION_KEY);

export function encryptSecret(plain: string, key: Buffer = encryptionKey()): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [VERSION, iv.toString("base64"), c.getAuthTag().toString("base64"), body.toString("base64")].join(":");
}

/** Throws if the value was altered or the key is not the one it was encrypted with. */
export function decryptSecret(stored: string, key: Buffer = encryptionKey()): string {
  const [v, iv, tag, body] = stored.split(":");
  if (v !== VERSION || !iv || !tag || body === undefined) throw new Error("The stored key is not in a format we can read.");
  try {
    const d = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"));
    d.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([d.update(Buffer.from(body, "base64")), d.final()]).toString("utf8");
  } catch {
    throw new Error("The stored key cannot be decrypted. ENCRYPTION_KEY may have changed: enter the storage keys again.");
  }
}
