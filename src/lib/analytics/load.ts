// One entry point per report section that also checks the switches, so the page and the CSV agree on what a person may see.
import type { PrismaClient } from "@prisma/client";
import type { Ctx } from "@/lib/auth/context";
import { isFeatureOn } from "@/lib/features/server";
import { businessReport, complianceReport, hiringReport, hrReport, type Filters, type Table } from "./service";
import { SECTIONS, type Section } from "./rules";

/** Sections this account may open: each needs its own module on as well as analytics. */
export async function sectionsOn(ctx: Ctx): Promise<Section[]> {
  const on = (k: Parameters<typeof isFeatureOn>[0]) => isFeatureOn(k, ctx.consultancyId, ctx.plan);
  const [req, inv, comp, hr] = await Promise.all([on("requisition_tracker"), on("invoicing"), on("compliance_calendar"), on("staff_profiles")]);
  const ok: Record<Section, boolean> = { hiring: req, business: inv, compliance: comp, hr };
  return SECTIONS.filter((s) => ok[s]);
}

export async function sectionTables(db: PrismaClient, ctx: Ctx, section: Section, f: Filters, now = new Date()): Promise<Table[] | null> {
  if (!(await sectionsOn(ctx)).includes(section)) return null;
  if (section === "hiring") return (await hiringReport(db, ctx, f, now)).tables;
  if (section === "business") return (await businessReport(db, ctx, f, now, { time: await isFeatureOn("time_tracking", ctx.consultancyId, ctx.plan) })).tables;
  if (section === "compliance") return (await complianceReport(db, ctx, f, now)).tables;
  return (await hrReport(db, ctx, f, { leave: await isFeatureOn("leave", ctx.consultancyId, ctx.plan) })).tables;
}
