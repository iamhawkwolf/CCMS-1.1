// Database side of the attempt limits (T3.3). Rules are in ratelimit.ts. Under a burst of simultaneous requests a
// few extra tries can slip through before the lock lands; that is acceptable for brute-force protection.
import { headers } from "next/headers";
import { db } from "@/lib/db";
import { POLICIES, ipFromForwarded, lockedForMs, registerHit, type PolicyName } from "./ratelimit";

export async function clientIp(): Promise<string | null> {
  const h = await headers();
  return ipFromForwarded(h.get("x-forwarded-for")) ?? ipFromForwarded(h.get("x-real-ip"));
}

export const keyFor = (policy: PolicyName, subject: string): string => `${policy}:${subject.trim().toLowerCase().slice(0, 200)}`;

/** Longest remaining lock across the keys, in milliseconds (0 = free to go on). */
export async function blockedMs(keys: string[], now = new Date()): Promise<number> {
  const rows = await db.rateLimit.findMany({ where: { key: { in: keys } } });
  return Math.max(0, ...rows.map((r) => lockedForMs(r, now)));
}

/** Records one hit against a key; returns the milliseconds it is now locked for (0 if not locked). */
export async function hit(policy: PolicyName, subject: string, now = new Date()): Promise<number> {
  const key = keyFor(policy, subject);
  const prev = await db.rateLimit.findUnique({ where: { key } });
  const next = registerHit(prev, now, POLICIES[policy]);
  await db.rateLimit.upsert({ where: { key }, create: { key, ...next }, update: next });
  return lockedForMs(next, now);
}

export async function clear(policy: PolicyName, subject: string): Promise<void> {
  await db.rateLimit.deleteMany({ where: { key: keyFor(policy, subject) } });
}

/** Removes counters whose window and lock are both long over. Run by the cleanup job. */
export async function purgeStaleLimits(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - 24 * 60 * 60_000);
  const r = await db.rateLimit.deleteMany({ where: { updatedAt: { lt: cutoff }, OR: [{ lockedUntil: null }, { lockedUntil: { lt: cutoff } }] } });
  return r.count;
}
