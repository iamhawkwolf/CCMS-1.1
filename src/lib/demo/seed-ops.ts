// Sample daily-operations data for the demo consultancy (M4): richer tasks now, and more as each M4 task lands.
// Called from resetDemo() after the HR data. Only ever writes rows that belong to the demo consultancy.
import { randomBytes } from "node:crypto";
import type { Client, PrismaClient } from "@prisma/client";
import { computeGst, invoiceNumber } from "@/lib/billing/gst";
import { generateFromPlan } from "@/lib/invoicing/service";
import { periodOf, previousPeriod, type PlanLike } from "@/lib/invoicing/rules";
import { getStore } from "@/lib/storage";
import { COMPLIANCE_RULES } from "@/lib/compliance/rules";
import { addMonthsUtc } from "@/lib/hr/dates";
import { refreshComplianceTasks } from "@/lib/services/compliance";
import { anchorDayFor } from "@/lib/tasks/rules";
import { previousPeriod as previousReportPeriod } from "@/lib/reports/rules";
import { generateReport } from "@/lib/reports/service";

export interface OpsSeedInput {
  consultancyId: string;
  adminId: string;
  clients: { acme: Client; zenith: Client; bluewave: Client; greenfield: Client };
  staff: { meera: string; karan: string };
  employees: Record<string, string>;
  now: Date;
}

const DAY = 86_400_000;

// A tiny but valid-looking PDF: enough for the "Open" link to show something in the demo.
const demoPdf = (title: string): Buffer => Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 120]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length 60>>stream\nBT /F1 12 Tf 20 60 Td (${title.replace(/[()\\]/g, "")}) Tj ET\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n`);

export async function seedOps(db: PrismaClient, i: OpsSeedInput): Promise<Record<string, number>> {
  const { consultancyId: cid, clients, staff, now } = i;
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const at = (days: number) => new Date(today.getTime() + days * DAY);
  const counts: Record<string, number> = {};

  // ---- T19 tasks ----
  const store = getStore();
  const attach = async (taskId: string, kind: string, fileName: string, uploadedById: string) => {
    const id = crypto.randomUUID().replace(/-/g, "");
    const key = `tasks/${cid}/${taskId}/${id}.pdf`;
    const bytes = demoPdf(fileName);
    await store.put(key, bytes, "application/pdf");
    await db.taskAttachment.create({ data: { id, taskId, kind, fileKey: key, fileName, contentType: "application/pdf", size: bytes.length, uploadedById } });
  };

  // A repeating payroll run with a checklist, sub-tasks, a comment thread that mentions someone, and a file.
  const payrollDue = at(6);
  const payroll = await db.task.create({
    data: {
      consultancyId: cid, clientId: clients.acme.id, title: "Monthly payroll run", description: "Attendance cut-off on the 25th. Payslips out by the 1st.", dueDate: payrollDue, status: "IN_PROGRESS", assigneeId: staff.meera,
      recurrence: "MONTHLY", recurrenceDay: anchorDayFor(payrollDue, "MONTHLY"), budgetMinutes: 480, createdById: i.adminId,
      checklist: { create: [{ text: "Collect attendance and leave", done: true, doneAt: at(-1), sortOrder: 0 }, { text: "Verify overtime and deductions", sortOrder: 1 }, { text: "Run payroll and check totals", sortOrder: 2 }, { text: "Send payslips", sortOrder: 3 }] },
      children: { create: [{ consultancyId: cid, clientId: clients.acme.id, title: "Get the attendance sheet from the plant", dueDate: at(2), assigneeId: staff.meera, status: "DONE", completedAt: at(-1) }, { consultancyId: cid, clientId: clients.acme.id, title: "Approval from the finance controller", dueDate: at(5), assigneeId: staff.meera }] },
    },
  });
  await db.taskComment.createMany({
    data: [
      { taskId: payroll.id, authorId: staff.meera, body: "Attendance is in. Two employees joined mid-month, so their pay is pro-rated.", createdAt: new Date(now.getTime() - 2 * DAY) },
      { taskId: payroll.id, authorId: i.adminId, body: "Thanks. @Meera Iyer please check the overtime for Peenya before we run it.", mentions: [staff.meera], createdAt: new Date(now.getTime() - 1 * DAY) },
    ],
  });
  await attach(payroll.id, "WORKING", "attendance-summary.pdf", staff.meera);
  counts.tasksRepeating = 1;

  // An overdue task with nobody chasing it: the reminder pass tells the admin ("escalation").
  await db.task.create({ data: { consultancyId: cid, clientId: clients.greenfield.id, title: "Collect signed contracts from new joiners", description: "Three joiners are still missing signed copies.", dueDate: at(-4), assigneeId: staff.meera, createdById: i.adminId } });

  // Tasks linked to an employee and an invoice.
  const invoice = await db.invoice.findFirst({ where: { clientId: clients.acme.id, status: "SENT" }, select: { id: true } });
  if (i.employees.imran) await db.task.create({ data: { consultancyId: cid, clientId: clients.acme.id, title: "Confirm Imran Qureshi after probation", dueDate: at(5), assigneeId: staff.meera, linkedType: "EMPLOYEE", linkedId: i.employees.imran, createdById: i.adminId } });
  if (invoice) await db.task.create({ data: { consultancyId: cid, clientId: clients.acme.id, title: "Follow up on the retainer invoice", dueDate: at(10), assigneeId: staff.karan, linkedType: "INVOICE", linkedId: invoice.id, createdById: i.adminId } });
  counts.tasksLinked = (i.employees.imran ? 1 : 0) + (invoice ? 1 : 0);

  // A filing with a challan and a discussion: the most recent finished PF filing of Acme.
  const filing = await db.task.findFirst({ where: { clientId: clients.acme.id, complianceKind: "PF", status: "DONE" }, orderBy: { dueDate: "desc" } });
  if (filing) {
    await attach(filing.id, "CHALLAN", "pf-challan.pdf", staff.meera);
    await attach(filing.id, "ACKNOWLEDGEMENT", "pf-acknowledgement.pdf", staff.meera);
    await db.taskComment.create({ data: { taskId: filing.id, authorId: staff.meera, body: "Filed on the portal. Challan and acknowledgement attached.", createdAt: filing.completedAt ?? now } });
  }

  // Per-client templates.
  await db.taskTemplate.createMany({
    data: [
      { consultancyId: cid, clientId: clients.acme.id, name: "Monthly payroll run", title: "Monthly payroll run", description: "Attendance cut-off on the 25th.", dueInDays: 7, recurrence: "MONTHLY", checklist: ["Collect attendance and leave", "Verify overtime and deductions", "Run payroll and check totals", "Send payslips"], subtasks: [{ title: "Get the attendance sheet", dueInDays: 2 }, { title: "Approval from finance", dueInDays: 5 }], createdById: i.adminId },
      { consultancyId: cid, clientId: clients.zenith.id, name: "Quarterly HR review", title: "Quarterly HR review", dueInDays: 14, recurrence: "QUARTERLY", checklist: ["Headcount and attrition", "Open compliance items", "Policy changes needed"], subtasks: [], createdById: i.adminId },
    ],
  });
  counts.taskTemplates = 2;

  // ---- T20 compliance depth ----
  // Every finished filing records the day it was filed; a few were filed late so the on-time view has something to show.
  const finished = await db.task.findMany({ where: { consultancyId: cid, complianceKind: { in: ["PF", "ESI", "PT", "TDS", "LWF"] }, status: "DONE" }, select: { id: true, dueDate: true, completedAt: true, complianceKind: true, clientId: true }, orderBy: { dueDate: "asc" } });
  let late = 0;
  for (const t of finished) {
    const lateBy = t.complianceKind === "ESI" && t.clientId === clients.acme.id && late < 1 ? 4 : t.complianceKind === "TDS" && t.clientId === clients.zenith.id && late < 2 ? 2 : 0;
    if (lateBy) late++;
    const filed = new Date(t.dueDate.getTime() + (lateBy ? lateBy : -1) * DAY);
    await db.task.update({ where: { id: t.id }, data: { filedOn: filed, completedAt: new Date(filed.getTime() + 6 * 3_600_000) } });
  }
  counts.filingsRecorded = finished.length;

  // Reminder-type rules switched on, and licences with renewal tasks (the refresh makes those tasks).
  await db.clientComplianceOption.createMany({ data: [{ clientId: clients.acme.id, minWage: true, bonus: true, gratuity: true }, { clientId: clients.greenfield.id, bonus: true }] });
  await db.clientRegistration.createMany({
    data: [
      { clientId: clients.acme.id, kind: "SHOPS_EST", number: "SE/KA/2019/4411", issuedOn: at(-320), expiresOn: at(45) },
      { clientId: clients.acme.id, kind: "CLRA_LICENCE", number: "CLRA/BLR/882", issuedOn: at(-165), expiresOn: at(200) },
      { clientId: clients.zenith.id, kind: "SHOPS_EST", number: "SE/MH/2020/7712", issuedOn: at(-345), expiresOn: at(20), note: "Renewal form is with the labour office" },
    ],
  });
  for (const [client, who] of [[clients.acme, staff.meera], [clients.zenith, staff.karan], [clients.greenfield, staff.meera]] as const) await refreshComplianceTasks(client, who, now, COMPLIANCE_RULES, db);

  // One employee reaches five years of service in about six weeks, so the gratuity reminder has something to say.
  if (i.employees.mohan) await db.employee.update({ where: { id: i.employees.mohan }, data: { joinedOn: addMonthsUtc(new Date(today.getTime() + 41 * DAY), -60) } });

  // ---- T21 time tracking ----
  // About two weeks of finished time for the two consultants (weekdays only), a typed-in entry that was edited with a reason,
  // some non-billable time, and a monthly hours budget for Acme that the tracked time is close to.
  const IST = 330 * 60_000;
  const people: Array<[string, string]> = [[staff.meera, clients.acme.id], [staff.karan, clients.zenith.id]];
  let tracked = 0;
  for (const [userId, clientId] of people) {
    const tasks = await db.task.findMany({ where: { consultancyId: cid, clientId, assigneeId: userId, parentId: null }, orderBy: { dueDate: "asc" }, take: 3, select: { id: true, title: true } });
    if (tasks.length === 0) continue;
    for (let back = 1; back <= 12; back++) {
      const day = at(-back);
      if (day.getUTCDay() === 0 || day.getUTCDay() === 6) continue;
      const parts = back % 3 === 0 ? [[0, 150], [1, 90]] : back % 2 === 0 ? [[1, 120], [2, 45]] : [[0, 195]];
      for (const [ti, minutes] of parts as Array<[number, number]>) {
        const task = tasks[ti % tasks.length]!;
        const startedAt = new Date(day.getTime() - IST + (9 + ti * 3) * 3_600_000);
        await db.timeEntry.create({ data: { taskId: task.id, userId, startedAt, endedAt: new Date(startedAt.getTime() + minutes * 60_000), minutes, billable: !(back % 5 === 0 && ti === 1), source: "TIMER" } });
        tracked++;
      }
    }
  }
  // The payroll task is close to its 8 hour budget.
  await db.timeEntry.createMany({ data: [180, 150, 75].map((minutes, n) => { const startedAt = new Date(at(-(n + 1)).getTime() - IST + 14 * 3_600_000); return { taskId: payroll.id, userId: staff.meera, startedAt, endedAt: new Date(startedAt.getTime() + minutes * 60_000), minutes, billable: true, source: "TIMER" }; }) });
  tracked += 3;
  // One typed-in entry that was corrected afterwards, with the reason kept.
  const fixedAt = new Date(at(-2).getTime() - IST + 9 * 3_600_000);
  await db.timeEntry.create({ data: { taskId: payroll.id, userId: staff.meera, startedAt: fixedAt, endedAt: new Date(fixedAt.getTime() + 60 * 60_000), minutes: 60, billable: true, source: "MANUAL", note: "Call with the plant HR", editedAt: now, editedById: i.adminId, editReason: "Call ran an hour, not 30 minutes" } });
  tracked++;
  // Acme's monthly hours: a little above what is tracked so far this month, so the "near the limit" warning shows.
  const monthFrom = new Date(`${new Date(now.getTime() + IST).toISOString().slice(0, 7)}-01T00:00:00.000Z`);
  const monthUsed = (await db.timeEntry.aggregate({ where: { task: { clientId: clients.acme.id }, startedAt: { gte: new Date(monthFrom.getTime() - IST) } }, _sum: { minutes: true } }))._sum.minutes ?? 0;
  if (monthUsed > 0) await db.client.update({ where: { id: clients.acme.id }, data: { timeBudgetMinutes: Math.ceil((monthUsed * 1.15) / 60) * 60 } });
  counts.timeEntries = tracked;

  // ---- T22 fee plans, receipts, TDS, credit note ----
  // A fee plan for every client, one of each kind. Acme's retainer is not drafted yet so "Draft ... now" has something to do;
  // Zenith's hourly plan is drafted from the time tracked above, so a timer shows up as a line on an invoice.
  const planStart = at(-200);
  const period = periodOf(now);
  await db.feePlan.createMany({
    data: [
      { consultancyId: cid, clientId: clients.acme.id, feeModel: "RETAINER", description: "HR retainer", ratePaise: 2_500_000, dueDays: 15, dayOfMonth: 1, startsOn: planStart, lastPeriod: previousPeriod(period) },
      { consultancyId: cid, clientId: clients.zenith.id, feeModel: "HOURLY", description: "HR advisory", ratePaise: 150_000, dueDays: 15, dayOfMonth: 1, startsOn: planStart },
      { consultancyId: cid, clientId: clients.greenfield.id, feeModel: "PER_HEAD", description: "Payroll and HR support", ratePaise: 80_000, dueDays: 10, dayOfMonth: 5, startsOn: planStart, lastPeriod: previousPeriod(period) },
      { consultancyId: cid, clientId: clients.bluewave.id, feeModel: "FIXED", description: "Placement fee", ratePaise: 6_000_000, dueDays: 30, dayOfMonth: 1, startsOn: planStart, autoDraft: false },
    ],
  });
  counts.feePlans = 4;
  const zPlan = await db.feePlan.findUnique({ where: { clientId: clients.zenith.id } });
  if (zPlan) {
    const r = await generateFromPlan(db, zPlan as unknown as PlanLike & { consultancyId: string; clientId: string }, period, now, { through: now });
    if (r.ok && r.id && !r.skipped) { await db.feePlan.update({ where: { id: zPlan.id }, data: { lastPeriod: period } }); counts.hourlyInvoice = 1; }
  }

  // Every invoice that has been sent gets a link for the client, every payment a receipt, and the numbers carry on from there.
  const sent = await db.invoice.findMany({ where: { consultancyId: cid, status: { not: "DRAFT" } }, select: { id: true } });
  for (const inv of sent) await db.invoice.update({ where: { id: inv.id }, data: { shareToken: randomBytes(24).toString("base64url"), sentAt: at(-5) } });
  const pays = await db.payment.findMany({ where: { invoice: { consultancyId: cid } }, orderBy: { paidAt: "asc" } });
  let rn = 1;
  for (const p of pays) await db.receipt.create({ data: { consultancyId: cid, invoiceId: p.invoiceId, paymentId: p.id, number: invoiceNumber("RCT", rn++, p.paidAt), amountPaise: p.amountPaise, issuedAt: p.paidAt } });
  await db.consultancy.update({ where: { id: cid }, data: { nextReceiptNo: rn } });
  counts.receipts = pays.length;

  // Acme's open retainer invoice: the client deducted 10% TDS. Zenith's overdue invoice: part of it credited.
  const acmeOpen = await db.invoice.findFirst({ where: { clientId: clients.acme.id, status: "SENT" }, orderBy: { issueDate: "desc" } });
  if (acmeOpen) await db.invoice.update({ where: { id: acmeOpen.id }, data: { tdsPaise: Math.round(acmeOpen.subtotalPaise / 10), tdsSection: "194J", status: "PARTIALLY_PAID" } });
  const zOverdue = await db.invoice.findFirst({ where: { clientId: clients.zenith.id, status: "SENT", sourceKey: null }, orderBy: { issueDate: "asc" } });
  if (zOverdue) {
    const gst = computeGst(500_000, "KA", zOverdue.placeOfSupply);
    await db.creditNote.create({ data: { consultancyId: cid, invoiceId: zOverdue.id, clientId: zOverdue.clientId, number: invoiceNumber("CN", 2, now), reason: "Part of the placement fee waived: candidate left within the guarantee period", ...gst, issueDate: at(-2), createdById: i.adminId } });
    await db.consultancy.update({ where: { id: cid }, data: { nextCreditNoteNo: 3 } });
    await db.invoice.update({ where: { id: zOverdue.id }, data: { status: "PARTIALLY_PAID" } });
    counts.creditNotes = 1;
  }
  // T24: Acme gets the monthly report on the 5th (last month's is already sent and sits in the portal); Zenith has a draft waiting for a note.
  const lastMonth = previousReportPeriod(now);
  await db.reportPlan.createMany({
    data: [
      { consultancyId: cid, clientId: clients.acme.id, enabled: true, sendDay: 5, emails: ["hr@acme.example"], whatsapp: [] },
      { consultancyId: cid, clientId: clients.zenith.id, enabled: true, sendDay: 7, holdForApproval: true, emails: ["accounts@zenith.example"], whatsapp: [] },
    ],
  });
  const acmeReport = await generateReport(db, cid, clients.acme.id, lastMonth, i.adminId, now);
  if (acmeReport.ok) {
    await db.monthlyReport.update({ where: { id: acmeReport.id }, data: { status: "SENT", sentAt: at(-2), sentById: i.adminId, sentTo: { emails: ["hr@acme.example"], whatsapp: [] }, summaryNote: "A steady month. The ESI filing ran four days late because the portal was down; it is now filed. Two candidate profiles are waiting for your review." } });
    await db.reportPlan.update({ where: { clientId: clients.acme.id }, data: { lastPeriod: lastMonth } });
  }
  await generateReport(db, cid, clients.zenith.id, lastMonth, i.adminId, now);
  counts.monthlyReports = 2;

  // T27: Acme's portal user has an offer to approve, an attendance sheet already approved, and one file they sent.
  const portalUser = await db.user.findFirst({ where: { clientId: clients.acme.id, role: "CLIENT_USER" }, select: { id: true } });
  await db.approval.createMany({
    data: [
      { consultancyId: cid, clientId: clients.acme.id, kind: "OFFER", title: "Offer letter for Sneha Rao, Senior Accountant", details: "Annual CTC 8.4 lakh, joining on the 1st of next month. Please approve so we can send it to the candidate.", requestedById: i.adminId, dueOn: at(3) },
      { consultancyId: cid, clientId: clients.acme.id, kind: "ATTENDANCE", title: "Attendance sheet, last month", requestedById: staff.meera, status: "APPROVED", decidedById: portalUser?.id ?? null, decidedAt: at(-6), decisionComment: "Looks right." },
    ],
  });
  if (portalUser) {
    const key = `client-uploads/${cid}/${clients.acme.id}/demo-attendance.pdf`;
    await getStore().put(key, Buffer.from(["%PDF-1.4", "% demo attendance sheet", ""].join("\n")), "application/pdf");
    await db.clientUpload.create({ data: { consultancyId: cid, clientId: clients.acme.id, category: "ATTENDANCE", title: "Attendance, last month", note: "Includes the overtime sheet.", fileKey: key, fileName: "attendance.pdf", contentType: "application/pdf", size: 32, uploadedById: portalUser.id, createdAt: at(-7) } });
  }
  counts.portalItems = 3;

  // T28: a couple of consent entries and a retention choice so the privacy screens are not empty.
  await db.consentRecord.createMany({
    data: [
      { consultancyId: cid, subjectKind: "EMPLOYEE", subjectId: null, subjectLabel: "Priya", purpose: "employment_records", textVersion: "2026-12", source: "upload_link", givenAt: at(-12) },
      { consultancyId: cid, subjectKind: "EMPLOYEE", subjectId: null, subjectLabel: "Rahul", purpose: "employment_records", textVersion: "2026-12", source: "upload_link", givenAt: at(-5) },
    ],
  });
  await db.retentionRule.create({ data: { consultancyId: cid, recordType: "rejected_candidates", months: 24, enabled: false } });
  counts.privacyItems = 3;
  return counts;
}
