// Unsubscribing from email (T25.5) without signing in: a link carries the address and a signature, so nobody can unsubscribe someone else.
import { createHmac, timingSafeEqual } from "node:crypto";

const SECRET_MIN = 16;

export function unsubSecret(env: Record<string, string | undefined> = process.env): string {
  const s = env.SESSION_SECRET;
  if (s && s.length >= SECRET_MIN) return s;
  if (env.NODE_ENV === "production") throw new Error("SESSION_SECRET must be set (16+ characters)");
  return "dev-only-insecure-secret-change-me";
}

const sign = (email: string, secret: string): string => createHmac("sha256", secret).update(`unsubscribe:${email}`).digest("base64url");

export const normaliseEmail = (e: string): string => e.trim().toLowerCase();

export function makeUnsubToken(email: string, secret: string = unsubSecret()): string {
  const e = normaliseEmail(email);
  return `${Buffer.from(e, "utf8").toString("base64url")}.${sign(e, secret)}`;
}

/** The address a valid token is for, or null. */
export function readUnsubToken(token: string, secret: string = unsubSecret()): string | null {
  const [a, sig, extra] = token.split(".");
  if (!a || !sig || extra !== undefined || token.length > 400) return null;
  let email: string;
  try { email = Buffer.from(a, "base64url").toString("utf8"); } catch { return null; }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email !== normaliseEmail(email)) return null;
  const want = Buffer.from(sign(email, secret)), got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got) ? email : null;
}
