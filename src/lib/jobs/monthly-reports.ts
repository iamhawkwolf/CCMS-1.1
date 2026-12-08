import { db } from "@/lib/db";
import { loadFeatureCheck } from "@/lib/features/bulk";
import { dueStep, monthLabel } from "@/lib/reports/rules";
import { generateReport, sendReportNow } from "@/lib/reports/service";
import { queueSafely } from "@/lib/notify";

/**
 * Monthly client reports (T24.4). From the 1st it drafts last month's report so an admin can read it and add a note; from the plan's send day
 * it sends it, unless the plan asks for approval first (then the admins are reminded instead). Safe to run any number of times: one report
 * per client per month, sent once, and every notice carries a dedupe key.
 */
export async function runMonthlyReports(now = new Date()): Promise<Record<string, number>> {
  const [plans, isOn] = await Promise.all([db.reportPlan.findMany({ where: { enabled: true, client: { active: true } }, include: { client: { select: { name: true, consultancy: { select: { plan: true } } } } } }), loadFeatureCheck()]);
  const out = { plans: plans.length, drafted: 0, sent: 0, held: 0, featureOff: 0, failed: 0 };
  for (const p of plans) {
    const due = dueStep(p, now);
    if (!due) continue;
    if (!isOn(p.consultancyId, p.clientId, "analytics")) { out.featureOff++; continue; }
    const made = await generateReport(db, p.consultancyId, p.clientId, due.period, null, now);
    if (!made.ok) { out.failed++; console.error(`[monthly-reports] ${p.client.name}: ${made.error}`); continue; }
    if (made.created) out.drafted++;
    if (due.step === "draft" || made.sent) continue;
    if (p.holdForApproval) {
      out.held++;
      const admins = await db.user.findMany({ where: { consultancyId: p.consultancyId, role: "ADMIN", active: true }, select: { id: true } });
      for (const a of admins) await queueSafely({ consultancyId: p.consultancyId, plan: p.client.consultancy.plan, clientId: p.clientId, channel: "IN_APP", to: a.id, template: "hr_reminder", payload: { title: `Approve the ${monthLabel(due.period)} report for ${p.client.name}`, body: "It is ready to send. Read it, add a note if you like, and send it.", href: `/app/reports/${made.id}` }, dedupeKey: `report-hold:${made.id}:${a.id}` }, now);
      continue;
    }
    const sent = await sendReportNow(db, p.consultancyId, made.id, null, now);
    if (sent.ok) out.sent++; else { out.failed++; console.error(`[monthly-reports] ${p.client.name}: ${sent.error}`); }
  }
  return out;
}
