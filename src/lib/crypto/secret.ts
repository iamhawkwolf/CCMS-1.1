// Encrypts the values we must never keep readable in the database: PAN, Aadhaar and bank account numbers (staff
// profiles and onboarding), and a client's storage access keys. AES-256-GCM with a fresh random nonce per value, so a
// changed or truncated value is detected rather than decrypted to nonsense.
//
// The key comes from the ENCRYPTION_KEY environment variable, kept outside the database: a copy of the database alone
// reveals nothing, and losing the key means these values cannot be read again (keep a copy in a password manager).
// Accepted forms: 32 random bytes as 64 hex characters or as base64 (recommended: `openssl rand -base64 32`), or a long
// passphrase of 16+ characters, from which the 32-byte key is derived with SHA-256.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

export class EncryptionKeyError extends Error {}
/** The same error under its older name (storage keys). */
export const MissingKeyError = EncryptionKeyError;

const PREFIX = "v1";

export function loadKey(raw: string | undefined = process.env.ENCRYPTION_KEY): Buffer {
  const v = raw?.trim();
  if (!v) throw new EncryptionKeyError("ENCRYPTION_KEY is not set. Add a 32-byte key (openssl rand -base64 32) to the server's environment before saving PAN, Aadhaar, bank, storage-key or document-link values.");
  if (/^[0-9a-fA-F]{64}$/.test(v)) return Buffer.from(v, "hex");
  if (/^[A-Za-z0-9+/]{43}=$/.test(v)) {
    const b = Buffer.from(v, "base64");
    if (b.length === 32) return b;
  }
  if (v.length >= 16) return createHash("sha256").update(v).digest();
  throw new EncryptionKeyError("ENCRYPTION_KEY must be 32 bytes: 64 hex characters, or base64 of 32 random bytes (openssl rand -base64 32), or a passphrase of 16+ characters.");
}

export const deriveKey = loadKey;
export const encryptionKey = (): Buffer => loadKey();

export const hasEncryptionKey = (): boolean => {
  try { loadKey(); return true; } catch { return false; }
};

export function encryptSecret(plain: string, key: Buffer = loadKey()): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [PREFIX, iv.toString("base64url"), c.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
}

type Decrypted = { ok: true; value: string } | { ok: false; reason: "format" | "key" };

function open(stored: string, key: Buffer): Decrypted {
  const [v, iv, tag, ct] = stored.split(".");
  if (v !== PREFIX || !iv || !tag || ct === undefined) return { ok: false, reason: "format" };
  try {
    const d = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return { ok: true, value: Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8") };
  } catch {
    return { ok: false, reason: "key" };
  }
}

/** For display and reports: returns null when the value is empty, not ours, was changed, or was made with another key. */
export function decryptSecret(stored: string | null | undefined, key?: Buffer): string | null {
  if (!stored) return null;
  const r = open(stored, key ?? loadKey());
  return r.ok ? r.value : null;
}

/** For code that must act on the value (connecting to storage): throws, saying why, instead of returning null. */
export function decryptSecretStrict(stored: string, key: Buffer = loadKey()): string {
  const r = open(stored, key);
  if (r.ok) return r.value;
  throw new Error(r.reason === "format" ? "The stored key is not in a format we can read." : "The stored key cannot be decrypted. ENCRYPTION_KEY may have changed: enter the storage keys again.");
}
