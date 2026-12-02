import { db } from "@/lib/db";
import { loadFeatureCheck } from "@/lib/features/bulk";
import { ensureEntitlements } from "@/lib/hr/leave-service";
import { istToday } from "@/lib/time";

/**
 * Credits yearly grants and monthly leave, and carries balances over when a new leave year starts, for every current
 * employee of a client with leave switched on. Each entry has a key, so running it again (or twice at once) adds nothing.
 */
export async function runLeaveAccrual(now = new Date()): Promise<Record<string, number>> {
  const today = istToday(now);
  const [employees, isOn] = await Promise.all([
    db.employee.findMany({ where: { status: { not: "EXITED" }, client: { active: true } }, select: { id: true, clientId: true, joinedOn: true, status: true, client: { select: { consultancyId: true } } } }),
    loadFeatureCheck(),
  ]);
  const eligible = employees.filter((e) => isOn(e.client.consultancyId, e.clientId, "leave"));
  let credited = 0;
  // In slices, so one pass never holds the whole table's ledger in memory.
  for (let i = 0; i < eligible.length; i += 100) credited += await ensureEntitlements(db, eligible.slice(i, i + 100), today);
  return { employees: employees.length, featureOff: employees.length - eligible.length, credited };
}
