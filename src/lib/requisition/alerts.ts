// T5.7: when to tell the owner a requisition needs attention. Each alert has a "bucket" key; the job queues one message per
// bucket (as a dedupe key), so running every hour, or catching up after downtime, never repeats an alert.
import type { RequisitionStatus } from "@prisma/client";
import { complianceBucket } from "@/lib/jobs/rules";
import { ageDays, deadlineDays } from "./rules";

/** An open requisition is "ageing" once it has been open this long without being filled. Alerts at each step, once. */
export const AGEING_MILESTONES = [30, 60, 90] as const;

export interface AlertInput { status: RequisitionStatus; deadline: Date | null; createdAt: Date }

export interface RequisitionAlert {
  kind: "deadline" | "ageing";
  /** Stable for one moment, for example "deadline:due-3" or "ageing:60". */
  bucket: string;
  /** Overdue and long-aged alerts also go to the admins, not only the recruiter. */
  escalate: boolean;
  days: number;
}

/**
 * Deadline: 7, 3, 1 and 0 days before, then every 3 days while overdue (the same rhythm as compliance tasks).
 * Ageing: when the requisition passes 30, 60 and 90 days open. A missed run sends only the latest milestone reached.
 * Only OPEN requisitions are chased: on hold, filled and cancelled ones are left alone.
 */
export function requisitionAlerts(r: AlertInput, now: Date): RequisitionAlert[] {
  if (r.status !== "OPEN") return [];
  const out: RequisitionAlert[] = [];

  const dl = deadlineDays(r, now);
  if (dl !== null) {
    const b = complianceBucket(dl);
    if (b) out.push({ kind: "deadline", bucket: `deadline:${b.key}`, escalate: b.kind === "overdue", days: dl });
  }

  const age = ageDays(r.createdAt, null, now);
  const reached = [...AGEING_MILESTONES].reverse().find((m) => age >= m);
  if (reached) out.push({ kind: "ageing", bucket: `ageing:${reached}`, escalate: reached >= 60, days: age });

  return out;
}
