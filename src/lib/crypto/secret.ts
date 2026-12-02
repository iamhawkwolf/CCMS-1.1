// Encrypts the few values we must never keep readable in the database (PAN, Aadhaar, bank account numbers, and
// links that have to be rebuilt later). AES-256-GCM with a fresh random nonce per value; the key comes from the
// ENCRYPTION_KEY environment variable: 32 random bytes written as 64 hex characters or as base64.
//   Generate one:  openssl rand -base64 32
// Losing the key means these values cannot be read again, so keep a copy in your password manager.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export class EncryptionKeyError extends Error {}

const PREFIX = "v1";

export function loadKey(raw: string | undefined = process.env.ENCRYPTION_KEY): Buffer {
  const v = raw?.trim();
  if (!v) throw new EncryptionKeyError("ENCRYPTION_KEY is not set. Add a 32-byte key (openssl rand -base64 32) to the server's environment before saving PAN, Aadhaar, bank or document-link values.");
  const key = /^[0-9a-fA-F]{64}$/.test(v) ? Buffer.from(v, "hex") : Buffer.from(v, "base64");
  if (key.length !== 32) throw new EncryptionKeyError("ENCRYPTION_KEY must be 32 bytes: 64 hex characters, or base64 of 32 random bytes (openssl rand -base64 32).");
  return key;
}

export const hasEncryptionKey = (): boolean => {
  try { loadKey(); return true; } catch { return false; }
};

export function encryptSecret(plain: string, key: Buffer = loadKey()): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [PREFIX, iv.toString("base64url"), c.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
}

/** Returns null when the value is not ours, was changed, or was made with another key. */
export function decryptSecret(stored: string | null | undefined, key?: Buffer): string | null {
  if (!stored) return null;
  const [v, iv, tag, ct] = stored.split(".");
  if (v !== PREFIX || !iv || !tag || !ct) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", key ?? loadKey(), Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
