// A load check with realistic volume (T29.6): one consultancy with 50 clients, 150 requisitions, 500 candidate profiles,
// 1,000 tasks and 1,000 employees, then the time the heavy screens take. It removes everything it made.
//
//   npm run load:check
//
// SAFETY: it writes a lot of rows. It refuses to run unless DATABASE_URL points at this machine, so it can never fill your live
// database. To run it against a separate, throw-away copy of the database on another host, add --remote-ok after checking the URL.
import "./_env";
import { db } from "../src/lib/db";
import { searchAll } from "../src/lib/search/service";
import { businessReport, complianceReport, hiringReport, hrReport } from "../src/lib/analytics/service";
import { resolveRange } from "../src/lib/analytics/rules";
import type { Ctx } from "../src/lib/auth/context";

const CLIENTS = 50, REQS_PER_CLIENT = 3, PROFILES = 500, TASKS_PER_CLIENT = 20, EMPLOYEES_PER_CLIENT = 20;
const STAGES = ["SUBMITTED", "SHORTLISTED", "INTERVIEW_SCHEDULED", "OFFERED", "JOINED", "REJECTED"] as const;

function assertSafe(): void {
  const url = process.env.DATABASE_URL ?? "";
  const local = /@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);
  if (!local && !process.argv.includes("--remote-ok")) throw new Error("DATABASE_URL is not on this machine, so the load check will not run. Use a local copy, or add --remote-ok if this is a throw-away database.");
}

async function timed<T>(label: string, fn: () => Promise<T>, budgetMs: number): Promise<{ label: string; ms: number; ok: boolean }> {
  const t = performance.now();
  await fn();
  const ms = Math.round(performance.now() - t);
  return { label, ms, ok: ms <= budgetMs };
}

async function main(): Promise<void> {
  assertSafe();
  const stamp = Date.now();
  const c = await db.consultancy.create({ data: { name: `Load check ${stamp}`, plan: "PRO" } });
  try {
    const admin = await db.user.create({ data: { consultancyId: c.id, email: `loadcheck-${stamp}@example.invalid`, name: "Load Admin", passwordHash: "x", role: "ADMIN" } });
    const ctx: Ctx = { userId: admin.id, name: admin.name, email: admin.email, role: "ADMIN", consultancyId: c.id, consultancyName: c.name, plan: "PRO", isDemo: false, clientId: null };
    const now = new Date();
    const day = 86_400_000;

    console.log("Creating data...");
    await db.client.createMany({ data: Array.from({ length: CLIENTS }, (_, i) => ({ consultancyId: c.id, name: `Client ${i + 1} Pvt Ltd`, state: "KA", gstin: `29LOAD${String(i).padStart(4, "0")}A1Z5` })) });
    const clients = await db.client.findMany({ where: { consultancyId: c.id }, select: { id: true } });
    await db.requisition.createMany({ data: clients.flatMap((cl, i) => Array.from({ length: REQS_PER_CLIENT }, (_, j) => ({ consultancyId: c.id, clientId: cl.id, title: `Role ${i}-${j}`, createdAt: new Date(now.getTime() - ((i * 7 + j * 13) % 120) * day) }))) });
    const reqs = await db.requisition.findMany({ where: { consultancyId: c.id }, select: { id: true } });
    await db.profile.createMany({ data: Array.from({ length: PROFILES }, (_, i) => ({ requisitionId: reqs[i % reqs.length]!.id, name: `Candidate ${i}`, email: `cand${i}-${stamp}@example.invalid`, emailKey: `cand${i}-${stamp}@example.invalid`, phoneKey: String(9000000000 + i), stage: STAGES[i % STAGES.length]!, submittedAt: new Date(now.getTime() - (i % 100) * day) })) });
    await db.task.createMany({ data: clients.flatMap((cl, i) => Array.from({ length: TASKS_PER_CLIENT }, (_, j) => ({ consultancyId: c.id, clientId: cl.id, title: `Task ${i}-${j}`, dueDate: new Date(now.getTime() + ((j % 40) - 20) * day), status: j % 3 === 0 ? ("DONE" as const) : ("TODO" as const) }))) });
    await db.employee.createMany({ data: clients.flatMap((cl, i) => Array.from({ length: EMPLOYEES_PER_CLIENT }, (_, j) => ({ clientId: cl.id, name: `Employee ${i}-${j}`, empCode: `E${j}` }))) });

    const range = resolveRange("12m", null, null, now);
    const results = [
      await timed("Search: a name", () => searchAll(db, ctx, "Candidate 25"), 800),
      await timed("Search: a client", () => searchAll(db, ctx, "Client 7"), 800),
      await timed("Analytics: hiring", () => hiringReport(db, ctx, { range }), 2500),
      await timed("Analytics: business", () => businessReport(db, ctx, { range }), 2500),
      await timed("Analytics: compliance", () => complianceReport(db, ctx, { range }), 2500),
      await timed("Analytics: HR", () => hrReport(db, ctx, { range }), 2500),
      await timed("Task list: all open, with clients", () => db.task.findMany({ where: { consultancyId: c.id, status: { not: "DONE" } }, include: { client: { select: { name: true } } }, orderBy: { dueDate: "asc" }, take: 200 }), 500),
      await timed("Requisitions with profile counts", () => db.requisition.findMany({ where: { consultancyId: c.id }, include: { _count: { select: { profiles: true } }, client: { select: { name: true } } }, take: 200 }), 800),
    ];
    console.log(`\nData: ${CLIENTS} clients, ${CLIENTS * REQS_PER_CLIENT} requisitions, ${PROFILES} profiles, ${CLIENTS * TASKS_PER_CLIENT} tasks, ${CLIENTS * EMPLOYEES_PER_CLIENT} employees\n`);
    for (const r of results) console.log(`${r.ok ? "ok  " : "SLOW"} ${String(r.ms).padStart(6)} ms  ${r.label}`);
    if (results.some((r) => !r.ok)) process.exitCode = 2;
  } finally {
    console.log("\nCleaning up...");
    await db.consultancy.delete({ where: { id: c.id } });
  }
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = process.exitCode || 1; }).finally(() => db.$disconnect());
