// Staff profiles, database side (T15). Every function that takes a Ctx checks the client through clientScope, so a
// consultant can only reach employees of clients assigned to them.
import type { Prisma, PrismaClient } from "@prisma/client";
import { clientScope, getClientFor, type Ctx } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { EncryptionKeyError, decryptSecret, encryptSecret, loadKey } from "@/lib/crypto/secret";
import { parseDateInput } from "./dates";
import type { EmployeeData } from "./employee";
import { currentJob } from "./jobs";
import { checkKyc, maskAadhaar, maskTail } from "./kyc";

type Db = PrismaClient;
export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export const employeeScope = (ctx: Ctx): Prisma.EmployeeWhereInput => ({ client: clientScope(ctx) });

export async function employeeFor(db: Db, ctx: Ctx, id: string) {
  return db.employee.findFirst({ where: { id, ...employeeScope(ctx) }, include: { client: { select: { id: true, name: true, state: true, pfNumber: true, esiNumber: true } } } });
}

const codeTaken = async (db: Db, clientId: string, empCode: string | null, exceptId?: string): Promise<boolean> =>
  !!empCode && !!(await db.employee.findFirst({ where: { clientId, empCode: { equals: empCode, mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } }));

export const dataForCreate = (clientId: string, d: EmployeeData, extra: { status?: "ONBOARDING" | "ACTIVE" } = {}) => ({
  clientId, name: d.name, empCode: d.empCode, email: d.email, phone: d.phone, designation: d.designation, department: d.department, location: d.location, joinedOn: d.joinedOn,
  dateOfBirth: d.dateOfBirth, gender: d.gender, address: d.address, emergencyName: d.emergencyName, emergencyPhone: d.emergencyPhone, noticeDays: d.noticeDays,
  probationEndsOn: d.probationEndsOn, annualCtc: d.annualCtc, status: extra.status ?? ("ACTIVE" as const),
});

/** The first line of job history, so the history starts from what the record was created with. */
const firstJob = (d: Pick<EmployeeData, "designation" | "department" | "annualCtc" | "joinedOn">, today: Date, userId: string) =>
  d.designation || d.department || d.annualCtc !== null ? { create: { effectiveFrom: d.joinedOn ?? today, designation: d.designation, department: d.department, annualCtc: d.annualCtc, note: "Joined", createdById: userId } } : undefined;

export async function createEmployee(db: Db, ctx: Ctx, clientId: string, d: EmployeeData, status: "ONBOARDING" | "ACTIVE" = "ACTIVE", today = new Date()): Promise<Result<{ id: string }>> {
  if (!(await getClientFor(ctx, clientId))) return { ok: false, error: "That client was not found" };
  if (await codeTaken(db, clientId, d.empCode)) return { ok: false, error: `Employee code ${d.empCode} is already used at this client` };
  const e = await db.employee.create({ data: { ...dataForCreate(clientId, d, { status }), jobHistory: firstJob(d, today, ctx.userId) } });
  return { ok: true, id: e.id };
}

export async function updateEmployee(db: Db, ctx: Ctx, id: string, d: EmployeeData): Promise<Result> {
  const e = await employeeFor(db, ctx, id);
  if (!e) return { ok: false, error: "Employee not found" };
  if (await codeTaken(db, e.clientId, d.empCode, id)) return { ok: false, error: `Employee code ${d.empCode} is already used at this client` };
  await db.employee.update({
    where: { id },
    data: { name: d.name, empCode: d.empCode, email: d.email, phone: d.phone, location: d.location, joinedOn: d.joinedOn, dateOfBirth: d.dateOfBirth, gender: d.gender, address: d.address, emergencyName: d.emergencyName, emergencyPhone: d.emergencyPhone, noticeDays: d.noticeDays, probationEndsOn: d.probationEndsOn },
  });
  return { ok: true };
}

export async function importEmployees(db: Db, ctx: Ctx, clientId: string, rows: EmployeeData[], today = new Date()): Promise<Result<{ created: number }>> {
  if (!(await getClientFor(ctx, clientId))) return { ok: false, error: "That client was not found" };
  await db.$transaction(rows.map((d) => db.employee.create({ data: { ...dataForCreate(clientId, d), jobHistory: firstJob(d, today, ctx.userId) } })));
  return { ok: true, created: rows.length };
}

// ── Job history ──────────────────────────────────────────────────────────────

export interface JobInput { effectiveFrom: string; designation: string; department: string; managerId: string; annualCtc: number | null; note: string }

export async function addJobChange(db: Db, ctx: Ctx, id: string, input: JobInput, today = new Date()): Promise<Result> {
  const e = await employeeFor(db, ctx, id);
  if (!e) return { ok: false, error: "Employee not found" };
  const on = parseDateInput(input.effectiveFrom);
  if (!on || on === "invalid") return { ok: false, error: "Enter the date this change starts" };
  const designation = input.designation.trim() || null, department = input.department.trim() || null, note = input.note.trim().slice(0, 300) || null;
  let managerId: string | null = null;
  if (input.managerId) {
    if (input.managerId === id) return { ok: false, error: "A person cannot report to themselves" };
    const m = await db.employee.findFirst({ where: { id: input.managerId, clientId: e.clientId }, select: { id: true } });
    if (!m) return { ok: false, error: "Pick a manager from this client's staff" };
    managerId = m.id;
  }
  if (!designation && !department && !managerId && input.annualCtc === null) return { ok: false, error: "Change at least one of designation, department, manager or pay" };
  await db.employeeJob.create({ data: { employeeId: id, effectiveFrom: on, designation, department, managerId, annualCtc: input.annualCtc, note, createdById: ctx.userId } });
  const cur = currentJob(await db.employeeJob.findMany({ where: { employeeId: id } }), today);
  await db.employee.update({
    where: { id },
    data: {
      ...(cur.designation !== null ? { designation: cur.designation } : {}),
      ...(cur.department !== null ? { department: cur.department } : {}),
      ...(cur.managerId !== null ? { managerId: cur.managerId } : {}),
      ...(cur.annualCtc !== null ? { annualCtc: cur.annualCtc } : {}),
    },
  });
  return { ok: true };
}

export async function addNote(db: Db, ctx: Ctx, id: string, body: string): Promise<Result> {
  if (!(await employeeFor(db, ctx, id))) return { ok: false, error: "Employee not found" };
  const text = body.replace(/\r\n?/g, "\n").trim();
  if (!text) return { ok: false, error: "Write the note first" };
  if (text.length > 2000) return { ok: false, error: "A note can be 2000 characters at most" };
  await db.employeeNote.create({ data: { employeeId: id, body: text, createdById: ctx.userId } });
  return { ok: true };
}

// ── KYC ──────────────────────────────────────────────────────────────────────

export interface KycInput { pan: string; aadhaar: string; bank: string; ifsc: string; bankName: string; uan: string; esi: string; clear: string[] }

/** Blank boxes keep what is stored. A typed value replaces it (encrypted if sensitive); "clear" removes it. */
export async function saveKyc(db: Db, ctx: Ctx, id: string, input: KycInput): Promise<Result> {
  const e = await employeeFor(db, ctx, id);
  if (!e) return { ok: false, error: "Employee not found" };
  const data: Prisma.EmployeeUpdateInput = {};
  const errors: string[] = [];
  const clear = new Set(input.clear);
  const sensitive: Array<["pan" | "aadhaar" | "bank", string, "panEnc" | "aadhaarEnc" | "bankAccountEnc", string]> = [
    ["pan", input.pan, "panEnc", "PAN"], ["aadhaar", input.aadhaar, "aadhaarEnc", "Aadhaar"], ["bank", input.bank, "bankAccountEnc", "Bank account"],
  ];
  let key: Buffer | null = null;
  for (const [kind, raw, col, label] of sensitive) {
    if (clear.has(kind)) { data[col] = null; continue; }
    const r = checkKyc(kind, raw);
    if (!r.ok) { errors.push(`${label}: ${r.error}`); continue; }
    if (r.value === null) continue;
    try { key ??= loadKey(); } catch (err) { return { ok: false, error: err instanceof EncryptionKeyError ? err.message : "Encryption is not set up" }; }
    data[col] = encryptSecret(r.value, key);
  }
  for (const [kind, raw, col, label] of [["ifsc", input.ifsc, "bankIfsc", "IFSC"], ["uan", input.uan, "uan", "UAN"], ["esi", input.esi, "esiNo", "ESI number"]] as const) {
    if (clear.has(kind)) { data[col] = null; continue; }
    const r = checkKyc(kind, raw);
    if (!r.ok) { errors.push(`${label}: ${r.error}`); continue; }
    if (r.value !== null) data[col] = r.value;
  }
  const bankName = input.bankName.trim().slice(0, 80);
  if (bankName) data.bankName = bankName;
  if (errors.length) return { ok: false, error: errors.join(". ") };
  if (Object.keys(data).length === 0) return { ok: false, error: "Nothing to save: type a value to add or change one" };
  await db.employee.update({ where: { id }, data });
  return { ok: true };
}

export interface KycView { pan: string | null; aadhaar: string | null; bank: string | null; ifsc: string | null; bankName: string | null; uan: string | null; esi: string | null; unreadable: boolean }

/** Masked forms for the screen. `unreadable` is set when a stored value cannot be decrypted (key changed or missing). */
export function kycView(e: { panEnc: string | null; aadhaarEnc: string | null; bankAccountEnc: string | null; bankIfsc: string | null; bankName: string | null; uan: string | null; esiNo: string | null }): KycView {
  let key: Buffer | undefined;
  try { key = loadKey(); } catch { key = undefined; }
  let unreadable = false;
  const mask = (stored: string | null, fn: (v: string) => string): string | null => {
    if (!stored) return null;
    const plain = key ? decryptSecret(stored, key) : null;
    if (plain === null) { unreadable = true; return "Stored, cannot be read"; }
    return fn(plain);
  };
  return { pan: mask(e.panEnc, (v) => maskTail(v)), aadhaar: mask(e.aadhaarEnc, maskAadhaar), bank: mask(e.bankAccountEnc, (v) => maskTail(v)), ifsc: e.bankIfsc, bankName: e.bankName, uan: e.uan, esi: e.esiNo, unreadable };
}

/** The full value, for an admin who asked to see it. The caller logs the view. */
export async function revealKyc(db: Db, ctx: Ctx, id: string, field: "pan" | "aadhaar" | "bank"): Promise<Result<{ value: string }>> {
  if (!can(ctx.role, "employees.reveal")) return { ok: false, error: "Only an admin can see full numbers" };
  const e = await employeeFor(db, ctx, id);
  if (!e) return { ok: false, error: "Employee not found" };
  const stored = field === "pan" ? e.panEnc : field === "aadhaar" ? e.aadhaarEnc : e.bankAccountEnc;
  if (!stored) return { ok: false, error: "Nothing is stored" };
  let plain: string | null;
  try { plain = decryptSecret(stored); } catch (err) { return { ok: false, error: err instanceof EncryptionKeyError ? err.message : "Could not read it" }; }
  return plain === null ? { ok: false, error: "The stored value cannot be read. The ENCRYPTION_KEY may have changed." } : { ok: true, value: plain };
}

// ── Numbers ──────────────────────────────────────────────────────────────────

export interface Headcount { clientId: string; total: number; onboarding: number; onNotice: number }

/** Current staff per client: everyone who has not exited. */
export async function headcountByClient(db: Db, ctx: Ctx): Promise<Map<string, Headcount>> {
  const rows = await db.employee.groupBy({ by: ["clientId", "status"], where: { ...employeeScope(ctx), status: { not: "EXITED" } }, _count: { _all: true } });
  const out = new Map<string, Headcount>();
  for (const r of rows) {
    const h = out.get(r.clientId) ?? { clientId: r.clientId, total: 0, onboarding: 0, onNotice: 0 };
    h.total += r._count._all;
    if (r.status === "ONBOARDING") h.onboarding += r._count._all;
    if (r.status === "ON_NOTICE") h.onNotice += r._count._all;
    out.set(r.clientId, h);
  }
  return out;
}
