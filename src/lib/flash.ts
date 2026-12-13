// One-time messages that cannot be forged. After an action the app sends people back to a page with "?error=..." or
// "?notice=..." and the page shows that text in a banner. Anyone could write such a link by hand and make the banner say
// anything. So every message the server sends is signed (and stamped with the time), and src/proxy.ts throws away any
// message that is not validly signed or is more than two minutes old. That also means a refresh a little later, or a link
// that is passed around, no longer shows the old message.
import { createHmac, timingSafeEqual } from "node:crypto";
import { redirect as nextRedirect } from "next/navigation";

export const FLASH_KEYS = ["error", "notice"] as const;
export const FLASH_MAX_AGE_MS = 2 * 60_000;

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (s && s.length >= 16) return s;
  if (process.env.NODE_ENV === "production") throw new Error("SESSION_SECRET must be set (16+ characters)");
  return "dev-only-flash-secret-not-for-production";
}

function mac(error: string, notice: string, ts: string): string {
  return createHmac("sha256", secret()).update(`${error}\n${notice}\n${ts}`).digest("base64url");
}

/** The same address with its message (if it has one) signed and time-stamped. */
export function signFlash(url: string): string {
  if (!url.startsWith("/") || url.startsWith("//")) return url;
  const u = new URL(url, "http://local");
  const error = u.searchParams.get("error");
  const notice = u.searchParams.get("notice");
  if (error === null && notice === null) return url;
  const ts = String(Date.now());
  u.searchParams.set("fts", ts);
  u.searchParams.set("fsig", mac(error ?? "", notice ?? "", ts));
  return u.pathname + u.search + u.hash;
}

/** True when the message in these query parameters was written by the server a moment ago. */
export function flashIsValid(p: URLSearchParams, now = Date.now()): boolean {
  const ts = p.get("fts");
  const sig = p.get("fsig");
  if (!ts || !sig || !/^\d{10,15}$/.test(ts)) return false;
  const age = now - Number(ts);
  if (age < -5000 || age > FLASH_MAX_AGE_MS) return false;
  const want = Buffer.from(mac(p.get("error") ?? "", p.get("notice") ?? "", ts));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** Drop-in for next/navigation's redirect: a message in the address is signed first. */
export function redirect(url: string): never {
  return nextRedirect(signFlash(url));
}
