import { db } from "@/lib/db";
import { formatRupees } from "@/lib/billing/gst";
import { loadFeatureCheck } from "@/lib/features/bulk";
import { planDue, type PlanLike } from "@/lib/invoicing/rules";
import { generateFromPlan } from "@/lib/invoicing/service";
import { queueSafely } from "@/lib/notify";

/**
 * Drafts the month's invoice for every fee plan that is due (T22.2). Drafts only: nothing reaches a client until someone checks and sends it.
 * Safe to run any number of times: a plan drafts once per month (its source key), and the admins are told once per draft.
 */
export async function runInvoicePlans(now = new Date()): Promise<Record<string, number>> {
  const [plans, isOn] = await Promise.all([db.feePlan.findMany({ where: { active: true, autoDraft: true, client: { active: true } }, include: { consultancy: { select: { plan: true } }, client: { select: { name: true } } } }), loadFeatureCheck()]);
  const out = { plans: plans.length, due: 0, drafted: 0, existing: 0, nothingToBill: 0, featureOff: 0, failed: 0, told: 0 };
  for (const plan of plans) {
    const period = planDue(plan as unknown as PlanLike, now);
    if (!period) continue;
    if (!isOn(plan.consultancyId, plan.clientId, "invoicing")) { out.featureOff++; continue; }
    out.due++;
    const res = await generateFromPlan(db, plan as unknown as PlanLike & { consultancyId: string; clientId: string }, period, now);
    if (!res.ok) { out.failed++; console.error(`[invoice-plans] ${plan.client.name}: ${res.error}`); continue; }
    if (!res.id) { out.nothingToBill++; await db.feePlan.update({ where: { id: plan.id }, data: { lastPeriod: period } }); continue; }
    if (res.skipped) { out.existing++; await db.feePlan.update({ where: { id: plan.id }, data: { lastPeriod: period } }); continue; }
    out.drafted++;
    await db.feePlan.update({ where: { id: plan.id }, data: { lastPeriod: period } });
    const inv = await db.invoice.findUnique({ where: { id: res.id }, select: { totalPaise: true, number: true } });
    const admins = await db.user.findMany({ where: { consultancyId: plan.consultancyId, role: "ADMIN", active: true }, select: { id: true } });
    for (const a of admins) {
      const r = await queueSafely({ consultancyId: plan.consultancyId, plan: plan.consultancy.plan, clientId: plan.clientId, channel: "IN_APP", to: a.id, template: "hr_reminder", payload: { title: `Draft invoice ready: ${res.number} for ${plan.client.name}`, body: `${inv ? formatRupees(inv.totalPaise) : ""} drafted from the fee plan. Check it and send it.`, href: `/app/invoices/${res.id}` }, dedupeKey: `invoice-plan-draft:${res.id}:${a.id}` }, now);
      if (r === "queued") out.told++;
    }
  }
  return out;
}
