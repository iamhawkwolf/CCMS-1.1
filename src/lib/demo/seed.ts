// Demo consultancy with a full set of sample data, for showing the product to prospective clients.
//
// resetDemo() deletes the demo consultancy (flagged isDemo) and builds a fresh one. It never touches any other
// consultancy, so it is safe to run on a database that also holds real accounts.
// Dates are relative to "now", so the data always looks current (some tasks overdue, some due soon).
import { ensureStarters } from "@/lib/docs/service";
import { seedHr } from "./seed-hr";
import { seedOps } from "./seed-ops";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import type { Client, PrismaClient, ProfileStage, User } from "@prisma/client";
import { defaultWindow, generateComplianceTasks } from "@/lib/compliance/generate";
import { maskContactDetails } from "@/lib/jd/mask";
import { computeGst, invoiceNumber, rupeesToPaise } from "@/lib/billing/gst";
import { emailKey, phoneKey } from "@/lib/requisition/stages";
import { keysOf } from "@/lib/candidate/fields";
import { DEMO_CONSULTANCY, DEMO_LOGINS } from "./mode";

const DAY = 86_400_000;

/** DEMO_PASSWORD if set. Otherwise "demo12345" on a developer machine and a random one in production (the one-click buttons still work). */
export function demoPassword(): string {
  return process.env.DEMO_PASSWORD || (process.env.NODE_ENV === "production" ? randomBytes(18).toString("base64url") : "demo12345");
}

const PATH: ProfileStage[] = ["SUBMITTED", "SHORTLISTED", "INTERVIEW_SCHEDULED", "OFFERED", "JOINED"];

interface Person { name: string; phone: string; email: string; company: string; years: number; ctc: number; expected: number; notice: number; stage: ProfileStage; daysAgo: number }

export interface DemoResult { consultancyId: string; adminId: string; counts: Record<string, number> }

export async function resetDemo(db: PrismaClient, now = new Date()): Promise<DemoResult> {
  // Also clears the older, unflagged demo made by the previous seed (same name, only @demo.test users).
  const stale = { OR: [{ isDemo: true }, { name: DEMO_CONSULTANCY, users: { every: { email: { endsWith: "@demo.test" } } } }] };
  // Retention rules are the one table without a cascade, so they must go first or the delete is refused.
  await db.retentionRule.deleteMany({ where: { consultancy: stale } });
  await db.consultancy.deleteMany({ where: stale });

  const hash = await bcrypt.hash(demoPassword(), 10);
  const at = (days: number) => new Date(now.getTime() + days * DAY);

  const c = await db.consultancy.create({
    data: { name: DEMO_CONSULTANCY, plan: "PRO", state: "KA", gstin: "29ABCDE1234F1Z5", address: "12 MG Road, Bengaluru 560001", pan: "ABCDE1234F", contactEmail: "accounts@demo.test", contactPhone: "080 4000 1200", bankAccountName: "Banyanroot Demo HR Services", bankName: "HDFC Bank", bankAccountNo: "50100123456789", bankIfsc: "HDFC0000123", upiId: "demohr@okhdfc", isDemo: true, nextInvoiceNo: 6 },
  });
  const mkUser = (name: string, email: string, role: User["role"], extra: { phone?: string; clientId?: string } = {}) =>
    db.user.create({ data: { consultancyId: c.id, name, email, passwordHash: hash, role, ...extra } });

  const admin = await mkUser("Santhosh R", DEMO_LOGINS.admin.email, "ADMIN", { phone: "9800000101" });
  await ensureStarters(db, c.id, admin.id); // the six starter letter templates, so Documents has something to show
  const meera = await mkUser("Meera Iyer", DEMO_LOGINS.consultant.email, "CONSULTANT", { phone: "9800000102" });
  const karan = await mkUser("Karan Shah", "karan@demo.test", "CONSULTANT", { phone: "9800000103" });

  const mkClient = (name: string, state: string, gstin: string, regs: Partial<Client>, contact: { name: string; phone: string; email?: string }) =>
    db.client.create({ data: { consultancyId: c.id, name, state, gstin, ...regs, contacts: { create: { ...contact, isPrimary: true } } } });

  const acme = await mkClient("Acme Textiles Pvt Ltd", "KA", "29AAACA1111A1Z1", { pfNumber: "KABLR0012345", esiNumber: "5300012345", ptNumber: "PT-KA-001", tan: "BLRA12345B" }, { name: "Ravi Kumar", phone: "9800000001", email: "ravi@acme.example" });
  const zenith = await mkClient("Zenith Logistics LLP", "MH", "27AAACZ2222B1Z2", { pfNumber: "MHBAN0054321", tan: "MUMZ54321C" }, { name: "Anita Desai", phone: "9800000002", email: "anita@zenith.example" });
  const bluewave = await mkClient("Bluewave Pharma Ltd", "TN", "33AAACB3333C1Z3", { pfNumber: "TNMAS0098765", esiNumber: "5100098765", ptNumber: "PT-TN-014", tan: "CHEB98765D" }, { name: "Dr. Lakshmi Narayan", phone: "9800000003", email: "lakshmi@bluewave.example" });
  const greenfield = await mkClient("Greenfield Foods", "KA", "29AAACG4444D1Z4", { pfNumber: "KABLR0076543", tan: "BLRG76543E" }, { name: "Imran Pasha", phone: "9800000004" });

  // Placement fee terms: a percentage for Acme, fixed fees for the others.
  await db.client.update({ where: { id: acme.id }, data: { feeKind: "PERCENT", feePercent: 8.33, feeTermsDays: 30, guaranteeDays: 90 } });
  await db.client.update({ where: { id: zenith.id }, data: { feeKind: "FIXED", feeFixedPaise: 8_500_000, feeTermsDays: 21, guaranteeDays: 60 } });
  await db.client.update({ where: { id: bluewave.id }, data: { feeKind: "FIXED", feeFixedPaise: 6_000_000, feeTermsDays: 15, guaranteeDays: 90 } });

  await db.clientAssignment.createMany({
    data: [
      ...[acme, zenith, bluewave, greenfield].map((x) => ({ userId: admin.id, clientId: x.id })),
      { userId: meera.id, clientId: acme.id },
      { userId: meera.id, clientId: greenfield.id },
      { userId: karan.id, clientId: zenith.id },
      { userId: karan.id, clientId: bluewave.id },
    ],
  });
  const clientUser = await mkUser("Ravi Kumar", DEMO_LOGINS.client.email, "CLIENT_USER", { clientId: acme.id });

  // Per-client switch overrides, so that screen has something to show.
  await db.featureSetting.createMany({
    data: [
      { consultancyId: c.id, scope: zenith.id, clientId: zenith.id, key: "jd_watermark", enabled: false },
      { consultancyId: c.id, scope: greenfield.id, clientId: greenfield.id, key: "whatsapp_reminders", enabled: false },
    ],
  });

  // Compliance calendar from last month to three months ahead. Past filings are done, except one overdue per
  // main client, so the dashboard has something to flag.
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const { to } = defaultWindow(now);
  const todayMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const owners = new Map<string, string>([[acme.id, meera.id], [zenith.id, karan.id], [bluewave.id, karan.id], [greenfield.id, meera.id]]);
  const overdue = new Map<string, string>([[acme.id, "PF"], [zenith.id, "TDS"]]);
  let taskCount = 0;
  for (const client of [acme, zenith, bluewave, greenfield]) {
    const regs = { pf: !!client.pfNumber, esi: !!client.esiNumber, pt: !!client.ptNumber, tds: !!client.tan, lwf: !!client.lwfNumber };
    const gen = generateComplianceTasks({ id: client.id, state: client.state, ...regs }, from, to);
    const stillOverdue = new Set<string>();
    const rows = gen.map((g) => {
      const past = g.dueDate.getTime() < todayMs - 2 * DAY;
      // Leave only the most recent past filing of one kind undone.
      const keepOpen = past && g.kind === overdue.get(client.id) && !stillOverdue.has(client.id) && g.dueDate.getTime() >= todayMs - 20 * DAY;
      if (keepOpen) stillOverdue.add(client.id);
      const done = past && !keepOpen;
      return { consultancyId: c.id, clientId: client.id, title: g.title, dueDate: g.dueDate, assigneeId: owners.get(client.id)!, complianceKind: g.kind, period: g.period, sourceKey: g.sourceKey, status: done ? ("DONE" as const) : ("TODO" as const), completedAt: done ? new Date(g.dueDate.getTime() - DAY) : null };
    });
    taskCount += (await db.task.createMany({ skipDuplicates: true, data: rows })).count;
  }
  const manual = [
    { client: acme, title: "Quarterly HR audit: collect attendance registers", days: 5, status: "IN_PROGRESS" as const, who: meera },
    { client: acme, title: "Appraisal cycle kick-off letters", days: 12, status: "TODO" as const, who: meera },
    { client: zenith, title: "Renew shops and establishment licence", days: 9, status: "TODO" as const, who: karan },
    { client: bluewave, title: "Review contract-labour agreements", days: -2, status: "TODO" as const, who: karan },
    { client: greenfield, title: "Update leave policy after state circular", days: 18, status: "TODO" as const, who: meera },
  ];
  await db.task.createMany({ data: manual.map((m) => ({ consultancyId: c.id, clientId: m.client.id, title: m.title, dueDate: new Date(todayMs + m.days * DAY), assigneeId: m.who.id, status: m.status })) });
  taskCount += manual.length;

  // Requisitions and candidates across every stage.
  type SeedReq = { client: Client; title: string; openings: number; min: number; max: number; deadlineDays: number; by: User; status: "OPEN" | "ON_HOLD" | "CLOSED"; source: "CONSULTANT" | "PORTAL" | "PHONE" | "WHATSAPP" | "EMAIL"; age: number; location: string; expMin: number; expMax: number; skills: string[]; notice: number; priority: "LOW" | "NORMAL" | "HIGH" | "URGENT"; notes?: string; reason?: string };
  const reqs: SeedReq[] = [
    // 42 days old: past the 30-day ageing mark, so the owner has an ageing alert.
    { client: acme, title: "Senior Accountant", openings: 2, min: 600000, max: 900000, deadlineDays: 21, by: meera, status: "OPEN", source: "PHONE", age: 42, location: "Bengaluru", expMin: 5, expMax: 9, skills: ["Tally", "GST filing", "Month-end close"], notice: 60, priority: "HIGH", notes: "Ravi called on Monday: the plant accounts team is a person short before the audit." },
    // Raised by the client in the portal, deadline already gone by: shows as overdue on the dashboard.
    { client: acme, title: "Payroll Executive", openings: 1, min: 350000, max: 500000, deadlineDays: -3, by: meera, status: "OPEN", source: "PORTAL", age: 18, location: "Bengaluru", expMin: 2, expMax: 5, skills: ["Payroll", "PF and ESI returns"], notice: 30, priority: "NORMAL" },
    { client: zenith, title: "Fleet Operations Manager", openings: 1, min: 1200000, max: 1800000, deadlineDays: 14, by: karan, status: "OPEN", source: "WHATSAPP", age: 20, location: "Pune", expMin: 8, expMax: 14, skills: ["Fleet management", "Vendor contracts"], notice: 90, priority: "URGENT", notes: "Anita sent this on WhatsApp after the weekly review." },
    { client: bluewave, title: "QA Analyst", openings: 1, min: 450000, max: 650000, deadlineDays: -10, by: karan, status: "CLOSED", source: "EMAIL", age: 30, location: "Chennai", expMin: 2, expMax: 5, skills: ["HPLC", "GMP documentation"], notice: 30, priority: "NORMAL" },
    { client: bluewave, title: "Production Chemist", openings: 3, min: 400000, max: 600000, deadlineDays: 40, by: karan, status: "OPEN", source: "PHONE", age: 11, location: "Chennai", expMin: 3, expMax: 7, skills: ["Batch records", "Solid dosage"], notice: 45, priority: "NORMAL" },
    // No candidates yet and on hold, with the reason on the timeline.
    { client: greenfield, title: "Payroll Specialist", openings: 1, min: 400000, max: 550000, deadlineDays: 25, by: meera, status: "OPEN", source: "EMAIL", age: 6, location: "Bengaluru", expMin: 3, expMax: 6, skills: ["Payroll", "PF and ESI returns"], notice: 45, priority: "NORMAL" },
    { client: zenith, title: "Warehouse Supervisor", openings: 2, min: 300000, max: 420000, deadlineDays: 60, by: karan, status: "ON_HOLD", source: "PHONE", age: 25, location: "Bhiwandi", expMin: 3, expMax: 6, skills: ["Inventory", "WMS"], notice: 30, priority: "LOW", reason: "Client paused hiring until the new warehouse lease is signed" },
  ];
  const people: Person[][] = [
    [
      { name: "Priya Nair", phone: "9845012345", email: "priya.nair@mail.example", company: "Sundaram Fabrics", years: 7, ctc: 720000, expected: 850000, notice: 30, stage: "SUBMITTED", daysAgo: 5 },
      { name: "Arjun Rao", phone: "9845012346", email: "arjun.rao@mail.example", company: "Kaveri Mills", years: 5.5, ctc: 640000, expected: 780000, notice: 45, stage: "SUBMITTED", daysAgo: 1 },
      { name: "Divya Menon", phone: "9845012347", email: "divya.m@mail.example", company: "Lotus Textiles", years: 8, ctc: 800000, expected: 900000, notice: 60, stage: "OFFERED", daysAgo: 4 },
      { name: "Karthik S", phone: "9845012348", email: "karthik.s@mail.example", company: "Brigade Garments", years: 6, ctc: 700000, expected: 820000, notice: 30, stage: "INTERVIEW_SCHEDULED", daysAgo: 6 },
      { name: "Sneha Pillai", phone: "9845012349", email: "sneha.p@mail.example", company: "Orchid Exports", years: 4, ctc: 520000, expected: 640000, notice: 15, stage: "REJECTED", daysAgo: 9 },
    ],
    [
      { name: "Rohit Verma", phone: "9845022341", email: "rohit.v@mail.example", company: "Prime Payroll Services", years: 3.5, ctc: 380000, expected: 450000, notice: 30, stage: "SUBMITTED", daysAgo: 4 },
      { name: "Fatima Sheikh", phone: "9845022342", email: "fatima.s@mail.example", company: "Zoom HR", years: 5, ctc: 420000, expected: 500000, notice: 30, stage: "SHORTLISTED", daysAgo: 2 },
    ],
    [
      { name: "Vikram Joshi", phone: "9845032341", email: "vikram.j@mail.example", company: "Western Freight", years: 12, ctc: 1500000, expected: 1750000, notice: 90, stage: "OFFERED", daysAgo: 8 },
      { name: "Sanjay Kulkarni", phone: "9845032342", email: "sanjay.k@mail.example", company: "Konkan Cargo", years: 10, ctc: 1300000, expected: 1600000, notice: 60, stage: "INTERVIEW_SCHEDULED", daysAgo: 3 },
      { name: "Neha Patil", phone: "9845032343", email: "neha.patil@mail.example", company: "Blue Dart Partner", years: 9, ctc: 1250000, expected: 1500000, notice: 45, stage: "SUBMITTED", daysAgo: 2 },
    ],
    [
      { name: "Anand Raman", phone: "9845042341", email: "anand.r@mail.example", company: "Apollo Labs", years: 4, ctc: 480000, expected: 600000, notice: 30, stage: "JOINED", daysAgo: 25 },
      { name: "Meenakshi V", phone: "9845042342", email: "meenakshi.v@mail.example", company: "Cipla Contract Unit", years: 3, ctc: 420000, expected: 560000, notice: 30, stage: "REJECTED", daysAgo: 28 },
    ],
    [
      { name: "Ganesh Babu", phone: "9845052341", email: "ganesh.b@mail.example", company: "Madras Pharma Works", years: 5, ctc: 450000, expected: 560000, notice: 30, stage: "SHORTLISTED", daysAgo: 3 },
      { name: "Revathi K", phone: "9845052342", email: "revathi.k@mail.example", company: "Sun Labs", years: 6, ctc: 500000, expected: 590000, notice: 45, stage: "SUBMITTED", daysAgo: 6 },
    ],
    [],
  ];
  // The payroll specialist role is index 5 and the warehouse role index 6 (listed after it above).
  people.splice(5, 0, [{ name: "Rohit Verma", phone: "9845022341", email: "rohit.v@mail.example", company: "Prime Payroll Services", years: 3.5, ctc: 380000, expected: 450000, notice: 30, stage: "SUBMITTED", daysAgo: 3 }]);

  let profileCount = 0;
  const candByPhone = new Map<string, string>();
  const profileIds: Array<{ req: number; id: string; name: string }> = [];
  const reqRows = [];
  for (const [i, r] of reqs.entries()) {
    const req = await db.requisition.create({
      data: {
        consultancyId: c.id, clientId: r.client.id, title: r.title, department: /payroll|accountant|finance/i.test(r.title) ? "Finance and Payroll" : /qa|chemist|production/i.test(r.title) ? "Production and Quality" : /fleet|warehouse|operations|logistics/i.test(r.title) ? "Operations" : null, openings: r.openings, budgetMin: r.min, budgetMax: r.max, deadline: at(r.deadlineDays), status: r.status, source: r.source, createdById: r.by.id, createdAt: at(-r.age), closedAt: r.status === "CLOSED" ? at(-8) : null,
        location: r.location, experienceMin: r.expMin, experienceMax: r.expMax, skills: r.skills, noticeMaxDays: r.notice, priority: r.priority, notes: r.notes ?? null, ownerId: r.by.id,
        statusReason: r.reason ?? null, statusChangedAt: r.status === "OPEN" ? null : at(r.status === "CLOSED" ? -8 : -6),
      },
    });
    reqRows.push(req);
    // History a real requisition would have: logged, assigned, and any hold or fill.
    await db.requisitionEvent.createMany({
      data: [
        { requisitionId: req.id, kind: "CREATED", actorId: r.source === "PORTAL" ? clientUser.id : r.by.id, data: { source: r.source }, at: at(-r.age) },
        { requisitionId: req.id, kind: "ASSIGNED", actorId: admin.id, data: { from: null, to: r.by.name, toId: r.by.id }, at: new Date(at(-r.age).getTime() + 3_600_000) },
        ...(r.status === "ON_HOLD" ? [{ requisitionId: req.id, kind: "HELD" as const, actorId: r.by.id, reason: r.reason, data: { from: "OPEN", to: "ON_HOLD" }, at: at(-6) }] : []),
        ...(r.status === "CLOSED" ? [{ requisitionId: req.id, kind: "CLOSED" as const, actorId: null, data: { joined: r.openings, openings: r.openings }, at: at(-8) }] : []),
      ],
    });
    for (const p of people[i]!) {
      const submitted = at(-p.daysAgo);
      // One candidate record per person: the same phone on a second requisition reuses it, so their history lists both.
      let candId = candByPhone.get(phoneKey(p.phone)!);
      if (!candId) {
        const skills = r.skills.slice(0, 2);
        const consented = ["Priya Nair", "Arjun Rao", "Divya Menon", "Vikram Joshi", "Rohit Verma"].includes(p.name);
        const cand = await db.candidate.create({
          data: {
            consultancyId: c.id, name: p.name, phone: p.phone, email: p.email, currentCompany: p.company, location: r.location, experienceYears: p.years, currentCtc: p.ctc, expectedCtc: p.expected, noticeDays: p.notice, skills, tags: p.name === "Priya Nair" ? ["accounts", "bengaluru"] : [], source: "REQUISITION", createdById: r.by.id, createdAt: submitted,
            ...keysOf({ phone: p.phone, email: p.email, skills }),
            ...(consented ? { consentMethod: "WHATSAPP" as const, consentAt: at(-p.daysAgo - 1), consentById: r.by.id } : {}),
          },
        });
        candId = cand.id;
        candByPhone.set(phoneKey(p.phone)!, candId);
      }
      const profile = await db.profile.create({
        data: { requisitionId: req.id, candidateId: candId, name: p.name, phone: p.phone, email: p.email, phoneKey: phoneKey(p.phone), emailKey: emailKey(p.email), currentCompany: p.company, experienceYears: p.years, currentCtc: p.ctc, expectedCtc: p.expected, noticeDays: p.notice, stage: p.stage, rejectionReason: p.stage === "REJECTED" ? (p.name === "Sneha Pillai" ? "SALARY" : "SKILLS") : null, submittedAt: submitted, stageChangedAt: p.stage === "SUBMITTED" ? submitted : at(-Math.max(1, p.daysAgo - 2)) },
      });
      // Event history: submitted, then each step up to the current stage (rejections branch off the previous step).
      const steps: ProfileStage[] = p.stage === "REJECTED" ? ["SUBMITTED", "SHORTLISTED", "REJECTED"] : PATH.slice(0, PATH.indexOf(p.stage) + 1);
      await db.profileEvent.createMany({
        data: steps.map((to, k) => ({ profileId: profile.id, fromStage: k === 0 ? null : steps[k - 1]!, toStage: to, comment: k === 0 ? "Profile submitted" : null, reason: to === "REJECTED" ? (p.name === "Sneha Pillai" ? "SALARY" : "SKILLS") : null, actorId: r.by.id, at: new Date(submitted.getTime() + k * DAY) })),
      });
      if (p.stage === "INTERVIEW_SCHEDULED" && p.name === "Karthik S") {
        // Round 1 held and reviewed by the client, round 2 coming up with a panel.
        const r1 = await db.interview.create({ data: { profileId: profile.id, round: 1, roundName: "Technical", scheduledAt: at(-4), status: "COMPLETED", mode: "VIDEO", meetingLink: "https://meet.example.com/acme-r1", durationMins: 45, createdById: r.by.id, panel: [{ name: "Ravi Kumar", email: "ravi@acme.example" }] } });
        await db.interviewFeedback.create({ data: { interviewId: r1.id, rating: 4, strengths: "Clear on GST and month-end close", concerns: "Has not used our ERP", recommendation: "ADVANCE", authorId: clientUser.id, authorName: clientUser.name, side: "CLIENT", createdAt: at(-3.8) } });
        await db.interviewEvent.createMany({ data: [{ interviewId: r1.id, kind: "CREATED", actorId: r.by.id, at: at(-6) }, { interviewId: r1.id, kind: "FEEDBACK", actorId: clientUser.id, reason: "ADVANCE", at: at(-3.8) }] });
        const r2 = await db.interview.create({ data: { profileId: profile.id, round: 2, roundName: "Final with the plant head", scheduledAt: at(2), status: "SCHEDULED", mode: "ONSITE", location: "Acme plant, Hosur", durationMins: 60, createdById: r.by.id, panel: [{ name: "Ravi Kumar", email: "ravi@acme.example" }] } });
        await db.interviewEvent.create({ data: { interviewId: r2.id, kind: "CREATED", actorId: r.by.id, at: at(-3) } });
      } else if (p.stage === "INTERVIEW_SCHEDULED") {
        // Times offered by the client; the candidate has not picked one yet.
        const iv = await db.interview.create({ data: { profileId: profile.id, round: 1, scheduledAt: null, status: "AWAITING_SLOT", mode: "VIDEO", meetingLink: "https://meet.example.com/zenith-r1", durationMins: 30, createdById: r.by.id, slots: { create: [at(1.4), at(2.4), at(3.4)].map((startsAt) => ({ startsAt })) } } });
        await db.interviewEvent.create({ data: { interviewId: iv.id, kind: "SLOTS_OFFERED", actorId: r.by.id, at: at(-1) } });
      }
      profileIds.push({ req: i, id: profile.id, name: p.name });
      profileCount++;
    }
  }

  // People in the pool who are not on any requisition: they show up under "Suggest from pool", in search, and on the duplicates page.
  const pool = [
    { name: "Kavitha Reddy", phone: "9845061001", email: "kavitha.r@mail.example", company: "Mysore Silks", location: "Bengaluru", years: 7, ctc: 720000, expected: 820000, notice: 30, skills: ["Tally", "GST filing", "Month-end close"], tags: ["accounts"], consent: true },
    { name: "Manoj Gowda", phone: "9845061002", email: null, company: "Hubli Traders", location: "Mysuru", years: 5, ctc: 540000, expected: 640000, notice: 15, skills: ["Tally", "Inventory accounting"], tags: [], consent: false },
    { name: "Deepa Nambiar", phone: "9845061003", email: "deepa.n@mail.example", company: "Kochi Exports", location: "Bengaluru", years: 8, ctc: 780000, expected: 900000, notice: 30, skills: ["Tally", "GST filing", "Month-end close"], tags: ["accounts"], consent: true, dns: "Blacklisted: left two accepted offers without informing us" },
    // The same person as "Arjun Rao" (same email), entered again with another phone: the duplicates page offers to merge them.
    { name: "Arjun K Rao", phone: "9845061004", email: "arjun.rao@mail.example", company: "Kaveri Mills", location: "Bengaluru", years: 5.5, ctc: 640000, expected: 780000, notice: 45, skills: ["Tally"], tags: [], consent: false },
  ];
  for (const x of pool) {
    const cand = await db.candidate.create({
      data: {
        consultancyId: c.id, name: x.name, phone: x.phone, email: x.email, currentCompany: x.company, location: x.location, experienceYears: x.years, currentCtc: x.ctc, expectedCtc: x.expected, noticeDays: x.notice, skills: x.skills, tags: x.tags, source: "MANUAL", createdById: meera.id, createdAt: at(-9),
        ...keysOf({ phone: x.phone, email: x.email, skills: x.skills }),
        ...(x.consent ? { consentMethod: "EMAIL" as const, consentAt: at(-12), consentById: meera.id } : {}),
        ...(x.dns ? { doNotSubmit: true, doNotSubmitReason: x.dns, doNotSubmitAt: at(-5), doNotSubmitById: admin.id } : {}),
      },
    });
    if (x.dns) await db.candidateNote.create({ data: { candidateId: cand.id, authorId: admin.id, body: "Client Acme complained after the second no-show. Do not submit again.", createdAt: at(-5) } });
  }
  const priya = await db.candidate.findFirst({ where: { consultancyId: c.id, phoneKey: "9845012345" } });
  if (priya) await db.candidateNote.create({ data: { candidateId: priya.id, authorId: meera.id, body: "Called on Tuesday. Happy to move only for a 10 percent hike, prefers the Bengaluru plant. Available after the 15th for interviews.", createdAt: at(-4) } });

  // A pack already shared on the first requisition, opened a few times, so the tracking has something to show.
  const first = profileIds.filter((x) => x.req === 0).slice(0, 3);
  await db.profile.update({ where: { id: first[0]!.id }, data: { pitch: "Seven years in textile accounts, strong on GST filing and month-end close. Based in Bengaluru.", reasonForChange: "Wants a larger accounts team" } });
  const pack = await db.sharePack.create({ data: { consultancyId: c.id, requisitionId: reqRows[0]!.id, note: "Three profiles for the Senior Accountant role.", expiresAt: at(10), createdById: meera.id, createdAt: at(-3), items: { create: first.map((x) => ({ profileId: x.id })) } } });
  await db.sharePackView.createMany({ data: [{ packId: pack.id, profileId: null, viewedAt: at(-2), ipTag: "demo-a", userAgent: "Chrome on Windows" }, { packId: pack.id, profileId: first[0]!.id, viewedAt: at(-2), ipTag: "demo-a", userAgent: "Chrome on Windows" }, { packId: pack.id, profileId: null, viewedAt: at(-1), ipTag: "demo-b", userAgent: "Safari on iPhone" }] });

  // A short conversation on one candidate, with a note the client cannot see.
  await db.profileComment.createMany({ data: [
    { profileId: first[0]!.id, authorId: clientUser.id, authorName: clientUser.name, side: "CLIENT", internal: false, body: "Can she join the Hosur plant for the first month?", createdAt: at(-2) },
    { profileId: first[0]!.id, authorId: meera.id, authorName: meera.name, side: "STAFF", internal: false, body: "Yes, she confirmed on the call. I will send the dates.", createdAt: at(-2) },
    { profileId: first[0]!.id, authorId: meera.id, authorName: meera.name, side: "STAFF", internal: true, body: "She is also talking to Kaveri Mills. Push for a quick decision.", createdAt: at(-1) },
  ] });

  // Offers in three states: waiting for the client's approval (the demo client can approve it), out with a candidate, and a placement inside its guarantee.
  const bk = (ctc: number) => { const basic = Math.round(ctc * 0.4); const hra = Math.round(basic / 2); return [{ name: "Basic", annual: basic }, { name: "House rent allowance", annual: hra }, { name: "Special allowance", annual: ctc - basic - hra }]; };
  const day = (n: number) => { const d = at(n); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); };
  const pid = (name: string) => profileIds.find((x) => x.name === name)!.id;
  await db.offer.createMany({ data: [
    { consultancyId: c.id, profileId: pid("Divya Menon"), status: "PENDING_APPROVAL", designation: "Senior Accountant", department: "Finance", location: "Bengaluru", reportingTo: "Finance Controller", probationMonths: 6, noticeDays: 60, ctc: 900000, breakup: bk(900000), joiningDate: day(35), validUntil: day(10), guaranteeDays: 90, createdById: meera.id },
    { consultancyId: c.id, profileId: pid("Vikram Joshi"), status: "SENT", designation: "Fleet Operations Manager", department: "Operations", location: "Pune", ctc: 1700000, breakup: bk(1700000), joiningDate: day(40), validUntil: day(4), sentAt: at(-2), approvedAt: at(-3), guaranteeDays: 90, createdById: karan.id },
    { consultancyId: c.id, profileId: pid("Anand Raman"), status: "ACCEPTED", designation: "QA Analyst", department: "Quality", location: "Chennai", ctc: 600000, breakup: bk(600000), joiningDate: day(-20), validUntil: day(-30), sentAt: at(-32), approvedAt: at(-33), respondedAt: at(-31), joining: "JOINED", joinedOn: day(-20), guaranteeDays: 90, guaranteeEndsOn: day(70), createdById: karan.id },
  ] });

  const jdText = "We are hiring a Senior Accountant for our Bengaluru plant.\nCTC 6 to 9 LPA. Send CVs to hr@acme.example or call Ravi on +91 98000 00001.";
  const jd = await db.jobDescription.create({
    data: { requisitionId: reqRows[0]!.id, originalText: jdText, maskedText: maskContactDetails(jdText).text, watermarkName: meera.name, createdById: meera.id, approved: true, shareLinks: { create: { token: "demo-share-link-token", createdById: meera.id, expiresAt: at(14) } } },
    include: { shareLinks: true },
  });
  await db.shareLinkView.createMany({ data: [{ linkId: jd.shareLinks[0]!.id, viewedAt: at(-1), userAgent: "Chrome on Windows" }, { linkId: jd.shareLinks[0]!.id, viewedAt: at(-0.2), userAgent: "Safari on iPhone" }] });

  // Invoices in every state. Karnataka to Karnataka splits into CGST and SGST; other states use IGST.
  const invoiceDefs = [
    { client: acme, seq: 1, status: "PAID" as const, issue: -35, due: -20, rupees: 25000, desc: "Monthly HR retainer (previous month)", paid: 1 },
    { client: acme, seq: 2, status: "SENT" as const, issue: -3, due: 12, rupees: 25000, desc: "Monthly HR retainer", paid: 0 },
    { client: zenith, seq: 3, status: "SENT" as const, issue: -25, due: -6, rupees: 85000, desc: "Placement fee: Fleet Operations Manager (part)", paid: 0 },
    { client: bluewave, seq: 4, status: "PARTIALLY_PAID" as const, issue: -18, due: 4, rupees: 60000, desc: "Placement fee: QA Analyst", paid: 0.5 },
    { client: greenfield, seq: 5, status: "DRAFT" as const, issue: 0, due: 15, rupees: 15000, desc: "Policy review and handbook update", paid: 0 },
  ];
  for (const d of invoiceDefs) {
    const sub = rupeesToPaise(d.rupees);
    const issue = at(d.issue);
    const inv = await db.invoice.create({
      data: {
        consultancyId: c.id, clientId: d.client.id, number: invoiceNumber("INV", d.seq, issue), status: d.status, feeModel: d.desc.startsWith("Monthly") ? "RETAINER" : "FIXED",
        issueDate: issue, dueDate: at(d.due), placeOfSupply: d.client.state, ...computeGst(sub, "KA", d.client.state),
        lines: { create: { description: d.desc, quantity: 1, ratePaise: sub, amountPaise: sub } },
      },
    });
    if (d.paid > 0) {
      const total = inv.totalPaise;
      await db.payment.create({ data: { invoiceId: inv.id, amountPaise: Math.round(total * d.paid), method: d.paid === 1 ? "UPI" : "BANK", reference: d.paid === 1 ? "UPI-2026-0091" : "NEFT-77120", paidAt: at(d.issue + 12) } });
    }
  }

  // Anand Raman's placement is billed on the Bluewave placement-fee invoice (number 4), part paid; a credit note shows how a refund looks.
  const placed = await db.offer.findFirst({ where: { profileId: pid("Anand Raman") } });
  const feeInvoice = await db.invoice.findFirst({ where: { consultancyId: c.id, clientId: bluewave.id, number: { endsWith: "0004" } } });
  if (placed && feeInvoice) {
    await db.offer.update({ where: { id: placed.id }, data: { invoiceId: feeInvoice.id, feePaise: 6_000_000 } });
    await db.creditNote.create({ data: { consultancyId: c.id, invoiceId: feeInvoice.id, clientId: bluewave.id, number: invoiceNumber("CN", 1, at(-2)), reason: "Goodwill adjustment on the first month's invoice", issueDate: at(-2), ...computeGst(rupeesToPaise(5000), "KA", "TN") } });
    await db.consultancy.update({ where: { id: c.id }, data: { nextCreditNoteNo: 2 } });
  }

  // M3: employees and the rest of the HR sample data.
  const hr = await seedHr(db, { consultancyId: c.id, adminId: admin.id, clients: { acme, zenith, bluewave, greenfield }, staff: { meera: meera.id, karan: karan.id }, now });

  // M4: daily operations (richer tasks, and more as each M4 task lands).
  const ops = await seedOps(db, { consultancyId: c.id, adminId: admin.id, clients: { acme, zenith, bluewave, greenfield }, staff: { meera: meera.id, karan: karan.id }, employees: hr.employees, now });

  return { consultancyId: c.id, adminId: admin.id, counts: { clients: 4, users: 4, tasks: taskCount, requisitions: reqs.length, profiles: profileCount, invoices: invoiceDefs.length, ...hr.counts, ...ops } };
}

/** True when a demo consultancy already exists. */
export async function demoExists(db: PrismaClient): Promise<boolean> {
  return (await db.consultancy.count({ where: { isDemo: true } })) > 0;
}
