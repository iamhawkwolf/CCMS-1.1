import { db } from "@/lib/db";
import { loadRules } from "@/lib/compliance/rules-service";
import { loadFeatureCheck } from "@/lib/features/bulk";
import { refreshComplianceTasks } from "@/lib/services/compliance";

/**
 * Keeps every client's compliance calendar filled three months ahead, and moves filings still to come when a rule changed.
 * Idempotent: existing tasks are never duplicated, and filings already due or finished are never touched.
 */
export async function runCalendarRollover(now = new Date()): Promise<Record<string, number>> {
  const [clients, isOn, rules] = await Promise.all([
    db.client.findMany({ where: { active: true }, include: { assignments: { take: 1, select: { userId: true } } } }),
    loadFeatureCheck(),
    loadRules(),
  ]);
  const out = { clients: clients.length, tasksCreated: 0, tasksMoved: 0, featureOff: 0 };
  for (const c of clients) {
    if (!isOn(c.consultancyId, c.id, "compliance_calendar")) {
      out.featureOff++;
      continue;
    }
    const r = await refreshComplianceTasks(c, c.assignments[0]?.userId ?? null, now, rules);
    out.tasksCreated += r.created;
    out.tasksMoved += r.updated;
  }
  return out;
}
