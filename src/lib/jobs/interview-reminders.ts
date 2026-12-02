import { db } from "@/lib/db";
import { loadFeatureCheck } from "@/lib/features/bulk";
import { tellInterviewPeople, loadInterview } from "@/lib/services/interview";
import { fmtIst, reminderBucket } from "@/lib/interview/rules";

/**
 * T10.4: reminds the candidate (email and WhatsApp) and the panel (email) the day before and about an hour before an interview.
 * Each reminder is sent once per person per bucket (the dedupe key holds the bucket and how many times the interview was moved),
 * so running every half hour never repeats one, and a rescheduled interview gets its own fresh reminders.
 */
export async function runInterviewReminders(now = new Date()): Promise<Record<string, number>> {
  const soon = new Date(now.getTime() + 25 * 3_600_000);
  const [rows, isOn] = await Promise.all([
    db.interview.findMany({ where: { status: "SCHEDULED", scheduledAt: { gt: now, lte: soon }, profile: { requisition: { status: "OPEN", client: { active: true } } } }, select: { id: true, scheduledAt: true, profile: { select: { requisition: { select: { consultancyId: true, clientId: true } } } } } }),
    loadFeatureCheck(),
  ]);
  const out = { considered: rows.length, day: 0, hour: 0, featureOff: 0 };
  for (const r of rows) {
    const bucket = reminderBucket(now, r.scheduledAt!);
    if (!bucket) continue;
    const req = r.profile.requisition;
    if (!isOn(req.consultancyId, req.clientId, "requisition_tracker")) {
      out.featureOff++;
      continue;
    }
    const full = await loadInterview(req.consultancyId, r.id);
    if (!full) continue;
    const plan = (await db.consultancy.findUnique({ where: { id: req.consultancyId }, select: { plan: true } }))?.plan;
    if (!plan) continue;
    await tellInterviewPeople({ plan }, full, `is ${bucket === "day" ? "coming up" : "starting soon"}: ${fmtIst(full.scheduledAt!)}`, `remind-${bucket}`);
    out[bucket]++;
  }
  return out;
}
