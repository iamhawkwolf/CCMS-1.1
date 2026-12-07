// Housekeeping: attempt counters, finished reset links and old email log rows do not need to live forever.
import { db } from "@/lib/db";
import { purgeStaleLimits } from "@/lib/auth/limits";
import { purgeOldResets } from "@/lib/auth/reset-service";
import { getStore } from "@/lib/storage";

export const EMAIL_LOG_KEEP_DAYS = 180;
/** Uploaded sheets and resumes nobody finished with hold other people's details; they do not stay for ever. */
export const STALE_INTAKE_DAYS = 30;

export async function runCleanup(now: Date): Promise<Record<string, number>> {
  const [limits, resets, emails] = await Promise.all([
    purgeStaleLimits(now),
    purgeOldResets(db, now),
    db.emailLog.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - EMAIL_LOG_KEEP_DAYS * 24 * 60 * 60_000) } } }).then((r) => r.count),
  ]);
  const cutoff = new Date(now.getTime() - STALE_INTAKE_DAYS * 24 * 60 * 60_000);
  const imports = (await db.candidateImport.deleteMany({ where: { createdAt: { lt: cutoff } } })).count;
  // A resume read but never submitted: delete the file as well as the row.
  const stale = await db.resumeUpload.findMany({ where: { createdAt: { lt: cutoff } }, select: { id: true, key: true }, take: 200 });
  let resumes = 0;
  for (const r of stale) {
    try {
      await getStore().delete(r.key);
      await db.resumeUpload.delete({ where: { id: r.id } });
      resumes++;
    } catch {
      /* leave it for the next run */
    }
  }
  // A shared-pack link travels in the outbox row until it is sent. Once sent (or given up on) the link is wiped from the row.
  const links = (await db.notification.updateMany({ where: { template: { in: ["profile_pack", "profile_pack_shared", "job_link", "job_link_shared", "interview_update", "offer_sent", "offer_expiring", "joining_reminder"] }, status: { in: ["SENT", "FAILED", "SKIPPED"] }, createdAt: { lt: new Date(now.getTime() - 3 * 24 * 60 * 60_000) }, NOT: { payload: { equals: { redacted: true } } } }, data: { payload: { redacted: true } } })).count;
  return { limits, resets, emails, imports, resumes, links };
}
