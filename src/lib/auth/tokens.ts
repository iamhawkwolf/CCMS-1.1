// Signed links for people who have no login: a client opening a shared pack, a candidate booking an interview or answering
// an offer. A token is "<id>.<signature>". The signature is an HMAC of the purpose and the id, made with SESSION_SECRET, so:
//   - nothing secret is stored in the database (a copy of it cannot be used to open anyone's link),
//   - a token cannot be changed to point at another record, or reused for another purpose (a pack link never opens an offer),
//   - staff can always show the same link again, and a link is withdrawn by marking its record revoked or expired.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export type TokenPurpose = "pack" | "booking" | "offer";

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 16) {
    if (process.env.NODE_ENV === "production") throw new Error("SESSION_SECRET must be set (16+ characters)");
    return "dev-only-insecure-secret-change-me";
  }
  return s;
}

const sign = (purpose: TokenPurpose, id: string, key: string): string => createHmac("sha256", key).update(`${purpose}:${id}`).digest("base64url").slice(0, 22);

export function signToken(purpose: TokenPurpose, id: string, key: string = secret()): string {
  return `${id}.${sign(purpose, id, key)}`;
}

/** The record id if the token is genuine for this purpose, else null. Constant-time comparison; never throws on junk. */
export function verifyToken(purpose: TokenPurpose, token: string, key: string = secret()): string | null {
  if (typeof token !== "string" || token.length > 80) return null;
  const dot = token.lastIndexOf(".");
  if (dot < 1) return null;
  const id = token.slice(0, dot);
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(id)) return null;
  const given = Buffer.from(token.slice(dot + 1));
  const want = Buffer.from(sign(purpose, id, key));
  return given.length === want.length && timingSafeEqual(given, want) ? id : null;
}

/** A short, non-reversible tag for an IP address, so repeat visits can be counted without keeping the address itself. */
export function hashIp(ip: string | null | undefined, key: string = secret()): string | null {
  return ip ? createHash("sha256").update(`${key}:ip:${ip}`).digest("hex").slice(0, 16) : null;
}
