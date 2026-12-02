// Housekeeping: attempt counters, finished reset links and old email log rows do not need to live forever.
import { db } from "@/lib/db";
import { purgeStaleLimits } from "@/lib/auth/limits";
import { purgeOldResets } from "@/lib/auth/reset-service";

export const EMAIL_LOG_KEEP_DAYS = 180;

export async function runCleanup(now: Date): Promise<Record<string, number>> {
  const [limits, resets, emails] = await Promise.all([
    purgeStaleLimits(now),
    purgeOldResets(db, now),
    db.emailLog.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - EMAIL_LOG_KEEP_DAYS * 24 * 60 * 60_000) } } }).then((r) => r.count),
  ]);
  return { limits, resets, emails };
}
