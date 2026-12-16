import { db } from "@/lib/db";
import { setupProgress, setupSteps } from "./setup";

/** Gathers the facts for the first-run checklist (T2.4) from the database. */
export async function loadSetup(consultancyId: string) {
  const [c, clientCount, staff, openInvites] = await Promise.all([
    db.consultancy.findUniqueOrThrow({ where: { id: consultancyId }, select: { id: true, gstin: true, state: true, address: true, bankAccountNo: true, upiId: true, logoKey: true, logoUpdatedAt: true, setupDismissedAt: true } }),
    db.client.count({ where: { consultancyId, active: true } }),
    db.user.count({ where: { consultancyId, role: { not: "CLIENT_USER" }, active: true } }),
    db.invite.count({ where: { consultancyId, role: { not: "CLIENT_USER" }, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } } }),
  ]);
  const steps = setupSteps({ ...c, clientCount, teammates: Math.max(0, staff - 1) + openInvites });
  return { steps, progress: setupProgress(steps), dismissed: !!c.setupDismissedAt };
}
