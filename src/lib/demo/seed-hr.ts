// Sample HR data for the demo consultancy: employees with job history, so the People screens have something to show.
// Called from resetDemo(). It only ever writes rows that belong to the demo consultancy's clients.
import type { Client, PrismaClient } from "@prisma/client";
import { encryptSecret, hasEncryptionKey } from "@/lib/crypto/secret";
import { addDaysUtc, addMonthsUtc, isoDate, utcDate } from "@/lib/hr/dates";
import { istToday } from "@/lib/time";
import { hashToken } from "@/lib/team/invites";
import { storeNewDoc } from "@/lib/vault/service";
import { DEFAULT_CHECKLIST, REQUEST_CHOICES, dueFrom } from "@/lib/hr/onboarding";
import { DEFAULT_LEAVE_TYPES, fixedHolidays, leaveDays } from "@/lib/hr/leave";
import { ensureEntitlements } from "@/lib/hr/leave-service";
import { DEFAULT_ASSETS, DEFAULT_HANDOVER, noticeServed } from "@/lib/hr/exit";
import { computeFnf, type FnfInputs } from "@/lib/hr/fnf";
import { defaultValues } from "@/lib/hr/policy";
import { templateByKey } from "@/lib/hr/policy-templates";
import { addPolicyVersion, createHandbook, createPolicy } from "@/lib/hr/policy-service";
import type { VaultCat } from "@/lib/vault/rules";

export interface HrSeedInput {
  consultancyId: string;
  adminId: string;
  clients: { acme: Client; zenith: Client; bluewave: Client; greenfield: Client };
  staff: { meera: string; karan: string };
  now: Date;
}

interface Row { key: string; client: "acme" | "zenith" | "bluewave" | "greenfield"; name: string; code: string; title: string; dept: string; loc: string; joinedDays: number; ctc: number; reportsTo?: string; email: string; phone: string; status?: "ONBOARDING" | "ACTIVE" | "ON_NOTICE" | "EXITED"; birthdayInDays?: number; anniversaryInDays?: number; probationInDays?: number; age?: number }

const ROWS: Row[] = [
  { key: "suresh", client: "acme", name: "Suresh Kamath", code: "E001", title: "Plant Manager", dept: "Operations", loc: "Bengaluru", joinedDays: -2100, ctc: 1800000, email: "suresh.k@acme.example", phone: "9845100001", birthdayInDays: 3, age: 47 },
  { key: "lakshmi", client: "acme", name: "Lakshmi Bhat", code: "E002", title: "Finance Controller", dept: "Finance", loc: "Bengaluru", joinedDays: -1500, ctc: 1500000, reportsTo: "suresh", email: "lakshmi.b@acme.example", phone: "9845100002", age: 41 },
  { key: "mohan", client: "acme", name: "Mohan Das", code: "E003", title: "Payroll Executive", dept: "Finance", loc: "Bengaluru", joinedDays: -700, ctc: 420000, reportsTo: "lakshmi", email: "mohan.d@acme.example", phone: "9845100003", age: 33 },
  { key: "deepa", client: "acme", name: "Deepa Hegde", code: "E004", title: "HR Executive", dept: "HR", loc: "Bengaluru", joinedDays: -730, ctc: 380000, reportsTo: "suresh", email: "deepa.h@acme.example", phone: "9845100004", anniversaryInDays: 2, age: 30 },
  { key: "imran", client: "acme", name: "Imran Qureshi", code: "E005", title: "Machine Operator", dept: "Production", loc: "Peenya", joinedDays: -175, ctc: 300000, reportsTo: "suresh", email: "imran.q@acme.example", phone: "9845100005", probationInDays: 5, age: 27 },
  { key: "kavya", client: "acme", name: "Kavya Rao", code: "E006", title: "Accounts Assistant", dept: "Finance", loc: "Bengaluru", joinedDays: 3, ctc: 360000, reportsTo: "lakshmi", email: "kavya.r@mail.example", phone: "9845100006", status: "ONBOARDING", age: 24 },
  { key: "vinod", client: "acme", name: "Vinod Kulkarni", code: "E000", title: "Stores Supervisor", dept: "Operations", loc: "Peenya", joinedDays: -2600, ctc: 540000, reportsTo: "suresh", email: "vinod.k@mail.example", phone: "9845100007", status: "ACTIVE", age: 44 },
  { key: "arvind", client: "zenith", name: "Arvind Mehta", code: "Z-01", title: "Branch Manager", dept: "Operations", loc: "Mumbai", joinedDays: -1900, ctc: 1900000, email: "arvind.m@zenith.example", phone: "9845200001", age: 45 },
  { key: "sunita", client: "zenith", name: "Sunita Pawar", code: "Z-02", title: "Dispatch Lead", dept: "Operations", loc: "Mumbai", joinedDays: -900, ctc: 520000, reportsTo: "arvind", email: "sunita.p@zenith.example", phone: "9845200002", age: 34 },
  { key: "rahul", client: "zenith", name: "Rahul Desai", code: "Z-03", title: "Fleet Coordinator", dept: "Operations", loc: "Pune", joinedDays: -420, ctc: 480000, reportsTo: "arvind", email: "rahul.d@zenith.example", phone: "9845200003", age: 31 },
  { key: "pooja", client: "zenith", name: "Pooja Shetty", code: "Z-04", title: "Accounts Executive", dept: "Finance", loc: "Mumbai", joinedDays: -1100, ctc: 450000, reportsTo: "arvind", email: "pooja.s@zenith.example", phone: "9845200004", age: 32 },
  { key: "karthikeyan", client: "bluewave", name: "Karthikeyan R", code: "B101", title: "Plant Head", dept: "Production", loc: "Chennai", joinedDays: -3000, ctc: 2200000, email: "karthikeyan.r@bluewave.example", phone: "9845300001", age: 50 },
  { key: "selvi", client: "bluewave", name: "Selvi Murugan", code: "B102", title: "Quality Manager", dept: "Quality", loc: "Chennai", joinedDays: -1600, ctc: 1100000, reportsTo: "karthikeyan", email: "selvi.m@bluewave.example", phone: "9845300002", age: 39 },
  { key: "ramesh", client: "bluewave", name: "Ramesh Babu", code: "B103", title: "Production Chemist", dept: "Production", loc: "Chennai", joinedDays: -500, ctc: 480000, reportsTo: "karthikeyan", email: "ramesh.b@bluewave.example", phone: "9845300003", age: 29 },
  { key: "farah", client: "greenfield", name: "Farah Sheikh", code: "G-1", title: "Operations Head", dept: "Operations", loc: "Bengaluru", joinedDays: -1300, ctc: 1400000, email: "farah.s@greenfield.example", phone: "9845400001", age: 40 },
  { key: "naveen", client: "greenfield", name: "Naveen Gowda", code: "G-2", title: "Packaging Supervisor", dept: "Production", loc: "Bengaluru", joinedDays: -300, ctc: 360000, reportsTo: "farah", email: "naveen.g@greenfield.example", phone: "9845400002", age: 28 },
];

export interface HrSeedResult { employees: Record<string, string>; counts: Record<string, number> }

export async function seedHr(db: PrismaClient, input: HrSeedInput): Promise<HrSeedResult> {
  const today = istToday(input.now);
  const ids: Record<string, string> = {};
  const encrypt = hasEncryptionKey();
  for (const r of ROWS) {
    const client = input.clients[r.client];
    let joinedOn = addDaysUtc(today, r.joinedDays);
    if (r.anniversaryInDays !== undefined) joinedOn = utcDate(today.getUTCFullYear() - 2, addDaysUtc(today, r.anniversaryInDays).getUTCMonth() + 1, addDaysUtc(today, r.anniversaryInDays).getUTCDate());
    const probationEndsOn = r.probationInDays !== undefined ? addDaysUtc(today, r.probationInDays) : addMonthsUtc(joinedOn, 6);
    if (r.probationInDays !== undefined) joinedOn = addMonthsUtc(probationEndsOn, -6);
    const dob = (() => {
      const base = addDaysUtc(today, r.birthdayInDays ?? 100 + r.name.length * 7);
      return utcDate(today.getUTCFullYear() - (r.age ?? 35), base.getUTCMonth() + 1, base.getUTCDate());
    })();
    const e = await db.employee.create({
      data: {
        clientId: client.id, empCode: r.code, name: r.name, email: r.email, phone: r.phone, designation: r.title, department: r.dept, location: r.loc, joinedOn, dateOfBirth: dob,
        gender: ["Lakshmi", "Deepa", "Kavya", "Sunita", "Pooja", "Selvi", "Farah"].includes(r.name.split(" ")[0]!) ? "Female" : "Male",
        noticeDays: r.ctc >= 1000000 ? 90 : 30, probationEndsOn, annualCtc: r.ctc, status: r.status ?? "ACTIVE", managerId: r.reportsTo ? ids[r.reportsTo] : null,
        ...(encrypt && ["suresh", "lakshmi", "mohan"].includes(r.key) ? { panEnc: encryptSecret(`ABCPD${1000 + r.name.length * 37}K`), aadhaarEnc: encryptSecret("5555" + String(1000 + r.name.length)), bankAccountEnc: encryptSecret("5010099" + String(100000 + r.name.length * 11)), bankIfsc: "HDFC0000123", bankName: "HDFC Bank", uan: "100" + String(900000000 + r.name.length * 13).slice(0, 9) } : {}),
        jobHistory: { create: [{ effectiveFrom: joinedOn, designation: r.title, department: r.dept, annualCtc: Math.round(r.ctc / (r.joinedDays < -900 ? 1.18 : 1) / 1000) * 1000, note: "Joined", createdById: input.adminId }, ...(r.joinedDays < -900 ? [{ effectiveFrom: addMonthsUtc(today, -9), annualCtc: r.ctc, note: "Annual increment", createdById: input.adminId }] : [])] },
      },
    });
    ids[r.key] = e.id;
  }
  await db.employeeNote.createMany({ data: [{ employeeId: ids.suresh!, body: "Prefers email over WhatsApp for anything about salary.", createdById: input.adminId }, { employeeId: ids.imran!, body: "Supervisor says the probation review can be done on the shop floor.", createdById: input.staff.meera }] });
  const vault = await seedVault(db, input, ids, today);
  const onboarding = await seedOnboarding(db, input, ids, today);
  const leave = await seedLeave(db, input, ids, today);
  const exits = await seedExit(db, input, ids, today);
  const policies = await seedPolicies(db, input, ids, today);
  return { employees: ids, counts: { employees: ROWS.length, vaultDocuments: vault, onboarding, leaveRequests: leave, exits, policies } };
}

/** A one-page PDF with a line of text, so the demo documents open for real. */
async function samplePdf(title: string, lines: string[]): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([420, 300]);
  page.drawText(title, { x: 30, y: 250, size: 16, font });
  lines.forEach((l, i) => page.drawText(l, { x: 30, y: 220 - i * 18, size: 10, font }));
  page.drawText("Sample document for the demo account", { x: 30, y: 24, size: 8, font });
  return doc.save();
}

/** Vault documents with real files. If file storage is not set up (a hosted copy without Blob), the vault is simply left empty. */
async function seedVault(db: PrismaClient, input: HrSeedInput, emp: Record<string, string>, today: Date): Promise<number> {
  const { acme, zenith, greenfield } = input.clients;
  const docs: Array<{ clientId: string; employee?: string; category: VaultCat; title: string; expiresInDays?: number; visible?: boolean; period?: string; versions?: number }> = [
    { clientId: acme.id, category: "CONTRACT", title: "Master services agreement", expiresInDays: 20, visible: true, versions: 2 },
    { clientId: acme.id, category: "STATUTORY", title: "Shops and establishment registration", expiresInDays: 210 },
    { clientId: acme.id, category: "POLICY", title: "Leave policy 2026", visible: true },
    { clientId: acme.id, employee: "suresh", category: "LETTER", title: "Appointment letter, Suresh Kamath" },
    { clientId: acme.id, employee: "suresh", category: "ID", title: "PAN card, Suresh Kamath" },
    { clientId: zenith.id, category: "STATUTORY", title: "Contract labour licence", expiresInDays: -5 },
    { clientId: zenith.id, category: "CONTRACT", title: "Fleet staffing agreement", expiresInDays: 90, visible: true },
    { clientId: greenfield.id, category: "ATTENDANCE", title: "Attendance register", period: new Date(today.getTime() - 20 * 86_400_000).toISOString().slice(0, 7) },
  ];
  let n = 0;
  try {
    for (const d of docs) {
      const bytes = await samplePdf(d.title, [`Category: ${d.category}`, d.expiresInDays !== undefined ? `Valid until ${new Date(today.getTime() + d.expiresInDays * 86_400_000).toISOString().slice(0, 10)}` : "No expiry"]);
      const res = await storeNewDoc(db, { consultancyId: input.consultancyId, clientId: d.clientId, employeeId: d.employee ? emp[d.employee]! : null, category: d.category, title: d.title, period: d.period ?? null, expiresOn: d.expiresInDays !== undefined ? new Date(today.getTime() + d.expiresInDays * 86_400_000) : null, clientVisible: d.visible, createdById: input.adminId, file: { name: `${d.title}.pdf`, bytes } });
      if (!res.ok) continue;
      n++;
      if (d.versions && d.versions > 1) {
        const key = `vault/${input.consultancyId}/${res.id}/v2-demo.pdf`;
        const { getStore } = await import("@/lib/storage");
        const second = await samplePdf(`${d.title} (renewed)`, ["Version 2"]);
        await getStore().put(key, Buffer.from(second), "application/pdf");
        await db.vaultVersion.create({ data: { docId: res.id, version: 2, fileKey: key, fileName: `${d.title} v2.pdf`, contentType: "application/pdf", size: second.length, note: "Renewed for the next year", uploadedById: input.adminId } });
        await db.vaultDoc.update({ where: { id: res.id }, data: { currentVersion: 2 } });
      }
      if (d.title === "Master services agreement") {
        const link = await db.vaultLink.create({ data: { docId: res.id, tokenHash: hashToken("demo-vault-link-token"), label: "Acme finance team", expiresAt: new Date(today.getTime() + 14 * 86_400_000), createdById: input.adminId, viewCount: 2, lastViewedAt: new Date(input.now.getTime() - 3_600_000) } });
        await db.vaultAccess.createMany({ data: [{ docId: res.id, linkId: link.id, action: "link_view", at: new Date(input.now.getTime() - 86_400_000) }, { docId: res.id, linkId: link.id, action: "link_view", at: new Date(input.now.getTime() - 3_600_000) }, { docId: res.id, userId: input.staff.meera, action: "view", at: new Date(input.now.getTime() - 7_200_000) }] });
      }
    }
  } catch (e) {
    console.warn("[demo] vault documents skipped:", e instanceof Error ? e.message : e);
  }
  return n;
}

/**
 * One person mid-onboarding (Kavya Rao at Acme, joining in 3 days): checklist part done, an open document request with one
 * paper received, and background checks. The candidate who joined at BlueWave (Anand Raman) is left for "Start onboarding".
 */
async function seedOnboarding(db: PrismaClient, input: HrSeedInput, emp: Record<string, string>, today: Date): Promise<number> {
  const employeeId = emp.kavya!;
  const joinedOn = addDaysUtc(today, 3);
  await db.onboarding.create({ data: { employeeId, clientId: input.clients.acme.id, createdById: input.adminId } });
  await db.checklistItem.createMany({
    data: DEFAULT_CHECKLIST.map((i, n) => ({ employeeId, scope: "ONBOARDING" as const, category: i.category, title: i.title, owner: i.owner, dueOn: dueFrom(joinedOn, i.offsetDays), sortOrder: n, ...(n < 3 && n !== 1 ? { doneAt: new Date(input.now.getTime() - 86_400_000), doneById: input.staff.meera } : {}) })),
  });
  let tokenEnc = "unavailable";
  try { if (hasEncryptionKey()) tokenEnc = encryptSecret("demo-joiner-upload-token"); } catch { /* the link still works for the joiner; only reminders need the stored copy */ }
  const items = REQUEST_CHOICES.filter((c) => ["id_proof", "pan", "bank"].includes(c.key));
  const req = await db.docRequest.create({ data: { consultancyId: input.consultancyId, employeeId, tokenHash: hashToken("demo-joiner-upload-token"), tokenEnc, expiresAt: new Date(input.now.getTime() + 11 * 86_400_000), items: items as never, createdById: input.staff.meera, createdAt: new Date(input.now.getTime() - 86_400_000), openedAt: new Date(input.now.getTime() - 3_600_000) } });
  try {
    const bytes = await samplePdf("ID proof", ["Kavya Rao", "Sample document for the demo account"]);
    await storeNewDoc(db, { consultancyId: input.consultancyId, clientId: input.clients.acme.id, employeeId, category: "ID", title: "ID proof: Kavya Rao", createdById: null, createdByLabel: "Employee upload link", file: { name: "id-proof.pdf", bytes }, requestId: req.id, requestKey: items[0]!.key });
  } catch (e) {
    console.warn("[demo] onboarding upload skipped:", e instanceof Error ? e.message : e);
  }
  await db.bgvCheck.createMany({ data: [
    { employeeId, kind: "Identity", vendor: "VerifyFast", status: "CLEAR", requestedOn: addDaysUtc(today, -4), completedOn: addDaysUtc(today, -1), createdById: input.staff.meera },
    { employeeId, kind: "Previous employment", vendor: "VerifyFast", status: "IN_PROGRESS", requestedOn: addDaysUtc(today, -4), note: "Waiting for the last employer's reply", createdById: input.staff.meera },
  ] });
  return 1;
}

/** Leave types and holidays for every client, balances for everyone, and a handful of requests (two waiting) plus one employee link. */
async function seedLeave(db: PrismaClient, input: HrSeedInput, emp: Record<string, string>, today: Date): Promise<number> {
  const clients = Object.values(input.clients);
  for (const c of clients) {
    await db.leaveType.createMany({ data: DEFAULT_LEAVE_TYPES.map((t) => ({ clientId: c.id, code: t.code, name: t.name, annualDays: t.annualDays, accrual: t.accrual, carryForwardMax: t.carryForwardMax, maxBalance: t.maxBalance, paid: t.paid, sortOrder: t.sortOrder })) });
    await db.holiday.createMany({ data: [today.getUTCFullYear(), today.getUTCFullYear() + 1].flatMap((y) => fixedHolidays(y, c.state).map((h) => ({ clientId: c.id, date: h.date, name: h.name }))), skipDuplicates: true });
  }
  await db.leaveSettings.create({ data: { clientId: input.clients.zenith.id, yearStartMonth: 4, weekOffs: "0" } });
  await db.leaveSettings.create({ data: { clientId: input.clients.bluewave.id, yearStartMonth: 1, weekOffs: "0,6" } });
  const people = await db.employee.findMany({ where: { id: { in: Object.values(emp) } }, select: { id: true, clientId: true, joinedOn: true, status: true } });
  await ensureEntitlements(db, people, today);
  const types = await db.leaveType.findMany({ where: { clientId: { in: clients.map((c) => c.id) } } });
  const typeOf = (clientId: string, code: string) => types.find((t) => t.clientId === clientId && t.code === code)!;
  const empRow = (key: string) => people.find((p) => p.id === emp[key])!;
  const weekday = (d: Date, off: number[]): Date => { let x = d; while (off.includes(x.getUTCDay())) x = addDaysUtc(x, 1); return x; };

  const specs: Array<{ key: string; client: Client; code: string; start: number; length: number; status: "APPROVED" | "PENDING"; half?: boolean; reason: string; link?: boolean }> = [
    { key: "mohan", client: input.clients.acme, code: "CL", start: -10, length: 1, status: "APPROVED", reason: "Family function" },
    { key: "deepa", client: input.clients.acme, code: "SL", start: -6, length: 2, status: "APPROVED", reason: "Fever" },
    { key: "imran", client: input.clients.acme, code: "CL", start: 5, length: 2, status: "PENDING", reason: "Travelling home" },
    { key: "lakshmi", client: input.clients.acme, code: "EL", start: 12, length: 3, status: "PENDING", reason: "Short trip", link: true },
    { key: "selvi", client: input.clients.bluewave, code: "EL", start: -20, length: 5, status: "APPROVED", reason: "Annual holiday" },
  ];
  for (const s of specs) {
    const off = s.client.id === input.clients.bluewave.id ? [0, 6] : [0];
    const from = weekday(addDaysUtc(today, s.start), off);
    let to = from;
    for (let n = 1; n < s.length; n++) to = weekday(addDaysUtc(to, 1), off);
    const days = leaveDays(from, to, false, off, new Set());
    const type = typeOf(s.client.id, s.code);
    const r = await db.leaveRequest.create({
      data: { employeeId: empRow(s.key).id, clientId: s.client.id, leaveTypeId: type.id, fromDate: from, toDate: to, days, reason: s.reason, status: s.status, viaLink: !!s.link, createdById: s.link ? null : input.staff.meera, ...(s.status === "APPROVED" ? { decidedById: input.staff.meera, decidedAt: addDaysUtc(from, -2) } : {}) },
    });
    if (s.status === "APPROVED") await db.leaveLedger.create({ data: { employeeId: r.employeeId, leaveTypeId: type.id, date: from, kind: "USED", days: -days, note: s.reason, refKey: `used:${r.id}`, requestId: r.id, createdById: input.staff.meera } });
  }
  await db.leaveLink.create({ data: { employeeId: emp.mohan!, tokenHash: hashToken("demo-leave-link-token"), expiresAt: addDaysUtc(today, 90), createdById: input.staff.meera } });
  return specs.length;
}

/**
 * Two exits at Acme: Vinod Kulkarni is serving notice (last day in 10 days) with part of the handover done and a draft full and
 * final worksheet, and Nisha Verma left 40 days ago with an approved sheet, so the attrition numbers have something in them.
 */
async function seedExit(db: PrismaClient, input: HrSeedInput, emp: Record<string, string>, today: Date): Promise<number> {
  const acme = input.clients.acme;
  const lwd = addDaysUtc(today, 10);
  const given = addDaysUtc(lwd, -30);
  const vinod = await db.employee.findUniqueOrThrow({ where: { id: emp.vinod! }, select: { joinedOn: true } });
  await db.exitCase.create({ data: { employeeId: emp.vinod!, clientId: acme.id, kind: "RESIGNATION", noticeGivenOn: given, lastWorkingOn: lwd, noticeDays: 30, reason: "Moving to another city with family", reasonCategory: "Relocation", createdById: input.staff.meera, createdAt: addDaysUtc(given, 0) } });
  await db.employee.update({ where: { id: emp.vinod! }, data: { status: "ON_NOTICE" } });
  const seed = (employeeId: string, scope: "EXIT_HANDOVER" | "EXIT_ASSET", items: typeof DEFAULT_HANDOVER, at: Date, doneUpTo: number) =>
    db.checklistItem.createMany({ data: items.map((i, n) => ({ employeeId, scope, category: i.category, title: i.title, owner: i.owner, dueOn: dueFrom(at, i.offsetDays), sortOrder: n, ...(n < doneUpTo ? { doneAt: new Date(input.now.getTime() - 86_400_000), doneById: input.staff.meera } : {}) })) });
  await seed(emp.vinod!, "EXIT_HANDOVER", DEFAULT_HANDOVER, lwd, 3);
  await seed(emp.vinod!, "EXIT_ASSET", DEFAULT_ASSETS, lwd, 0);
  const inputs: FnfInputs = {
    exitKind: "RESIGNATION", joinedOn: vinod.joinedOn ? addDaysUtc(vinod.joinedOn, 0).toISOString().slice(0, 10) : null, lastWorkingOn: lwd.toISOString().slice(0, 10), monthlyGross: 45000, monthlyBasic: 22500, monthDays: 30, encashBasisDays: 26,
    unpaidSalaryDays: 20, encashDays: 9, noticeRequiredDays: 30, noticeServedDays: noticeServed(given, lwd), noticeWaivedDays: 0, noticePayInLieuDays: 0, bonus: 0, otherEarnings: 0, reimbursements: 3200, advanceRecovery: 0, assetRecovery: 0, otherDeductions: 0, tds: 4000,
    gratuityApplies: true, deathOrDisability: false, count240: false,
  };
  const r = computeFnf(inputs);
  const exit = await db.exitCase.findFirstOrThrow({ where: { employeeId: emp.vinod! }, select: { id: true } });
  await db.fnfSheet.create({ data: { exitId: exit.id, inputs: inputs as never, lines: r.lines as never, net: r.net, status: "DRAFT", note: "Reimbursement is the October travel claim", updatedById: input.staff.meera } });

  // Someone who has already left, so attrition has a number.
  const left = addDaysUtc(today, -40), joined = addDaysUtc(today, -1000);
  const nisha = await db.employee.create({ data: { clientId: acme.id, empCode: "E-091", name: "Nisha Verma", email: "nisha.v@mail.example", phone: "9845100091", designation: "Sales Coordinator", department: "Sales", location: "Bengaluru", joinedOn: joined, gender: "Female", noticeDays: 30, annualCtc: 420000, status: "EXITED", exitedOn: left, archivedAt: addDaysUtc(left, 1) } });
  const nIn: FnfInputs = { ...inputs, joinedOn: joined.toISOString().slice(0, 10), lastWorkingOn: left.toISOString().slice(0, 10), monthlyGross: 35000, monthlyBasic: 17500, unpaidSalaryDays: 12, encashDays: 6, noticeServedDays: 30, reimbursements: 0, tds: 0 };
  const nr = computeFnf(nIn);
  const done = await db.exitCase.create({ data: { employeeId: nisha.id, clientId: acme.id, kind: "RESIGNATION", state: "COMPLETED", noticeGivenOn: addDaysUtc(left, -30), lastWorkingOn: left, noticeDays: 30, reason: "Better offer elsewhere", reasonCategory: "Better opportunity", interview: { mainReason: "Better opportunity", liked: "The team", improve: "Clearer growth path", managerRating: "4", recommend: "yes", rehire: "yes" }, interviewedOn: addDaysUtc(left, -2), interviewedById: input.staff.meera, createdById: input.staff.meera, createdAt: addDaysUtc(left, -30), completedAt: addDaysUtc(left, 1), completedById: input.staff.meera } });
  await db.fnfSheet.create({ data: { exitId: done.id, inputs: nIn as never, lines: nr.lines as never, net: nr.net, status: "APPROVED", approvedAt: addDaysUtc(left, 1), approvedById: input.staff.meera, updatedById: input.staff.meera } });
  return 2;
}

/**
 * Policies for Acme through the real service (so the PDFs and versions are real): a leave policy not yet checked by a lawyer, a
 * conduct policy at version 2 that has been, the POSH policy and a handbook. The leave policy has been sent to everyone at Acme:
 * some have acknowledged, one is waiting on a demo link. Acme's POSH committee has no external member, and its 2025 report is not filed.
 * Nothing is queued for sending.
 */
async function seedPolicies(db: PrismaClient, input: HrSeedInput, emp: Record<string, string>, today: Date): Promise<number> {
  const acme = input.clients.acme;
  const consultancy = await db.consultancy.findUniqueOrThrow({ where: { id: input.consultancyId }, select: { name: true, plan: true } });
  const admin = await db.user.findUniqueOrThrow({ where: { id: input.adminId }, select: { name: true, email: true } });
  const ctx = { userId: input.adminId, name: admin.name, email: admin.email, role: "ADMIN" as const, consultancyId: input.consultancyId, consultancyName: consultancy.name, plan: consultancy.plan, isDemo: true, clientId: null };
  const iso = (n: number) => isoDate(addDaysUtc(today, n));
  let made = 0;
  try {
    const leave = await createPolicy(db, ctx, acme.id, "leave", defaultValues(templateByKey("leave")!), { effectiveFrom: iso(-60) });
    if (!leave.ok) throw new Error(leave.error);
    const conduct = await createPolicy(db, ctx, acme.id, "conduct", defaultValues(templateByKey("conduct")!), { effectiveFrom: iso(-200), reviewedOn: iso(-210), note: "First version" });
    if (!conduct.ok) throw new Error(conduct.error);
    const v2 = await addPolicyVersion(db, ctx, conduct.id, "details", { values: { ...defaultValues(templateByKey("conduct")!), hours: "9:00 am to 5:30 pm, Monday to Saturday" } }, { effectiveFrom: iso(-20), reviewedOn: iso(-30), note: "Working hours changed to include Saturday" });
    if (!v2.ok) throw new Error(v2.error);
    const posh = await createPolicy(db, ctx, acme.id, "posh", { ...defaultValues(templateByKey("posh")!), presiding: "Lakshmi Bhat", contact: "icc@acme.example" }, { effectiveFrom: iso(-60) });
    if (!posh.ok) throw new Error(posh.error);
    const book = await createHandbook(db, ctx, acme.id, { title: "Acme Textiles employee handbook", intro: "Welcome to Acme Textiles. These are the rules that help us work well together.", policyIds: [conduct.id, leave.id, posh.id], effectiveFrom: iso(-10) });
    if (!book.ok) throw new Error(book.error);
    made = 4;
  } catch (e) {
    console.warn("[demo] policies skipped:", e instanceof Error ? e.message : e);
    return 0;
  }

  // The leave policy, sent to the people at Acme (no messages are queued from the demo).
  const leaveVersion = await db.policyVersion.findFirstOrThrow({ where: { policy: { clientId: acme.id, templateKey: "leave" }, version: 1 }, select: { id: true } });
  const people = await db.employee.findMany({ where: { clientId: acme.id, status: { in: ["ACTIVE", "ON_NOTICE", "ONBOARDING"] } }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const issue = await db.policyIssue.create({ data: { clientId: acme.id, policyVersionId: leaveVersion.id, title: "Leave Policy, version 1", expiresAt: addDaysUtc(today, 21), note: "Please read before the new leave year", createdById: input.staff.meera, createdAt: addDaysUtc(today, -9) } });
  const when = (n: number) => new Date(input.now.getTime() - n * 86_400_000);
  let n = 0;
  for (const p of people) {
    const demo = p.id === emp.mohan;
    const state = demo ? "sent" : n % 3 === 0 ? "opened" : n % 3 === 1 ? "done" : "sent";
    n++;
    await db.policyAck.create({ data: { issueId: issue.id, employeeId: p.id, tokenHash: hashToken(demo ? "demo-policy-ack-token" : `demo-ack-${p.id}`), sentAt: when(9), openedAt: state === "sent" ? null : when(8), acknowledgedAt: state === "done" ? when(7) : null, ackName: state === "done" ? p.name : null, createdAt: when(9) } });
  }

  // POSH: a committee with no external member, and no report filed for last year.
  await db.poshCommittee.create({ data: { clientId: acme.id, formedOn: addDaysUtc(today, -400), updatedById: input.staff.meera, members: [
    { name: "Lakshmi Bhat", role: "PRESIDING", woman: true, contact: "lakshmi.b@acme.example", termEndsOn: isoDate(addDaysUtc(today, 700)) },
    { name: "Deepa Hegde", role: "MEMBER", woman: true, contact: "deepa.h@acme.example", termEndsOn: null },
    { name: "Suresh Kamath", role: "MEMBER", woman: false, contact: "suresh.k@acme.example", termEndsOn: null },
  ] as never } });
  return made;
}
