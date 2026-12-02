"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getClientFor, requireCan } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { audit } from "@/lib/audit";
import type { FormState } from "@/components/action-form";
import { parseEmployee, readEmployeeCsv, type EmployeeErrors } from "@/lib/hr/employee";
import { parseAmount } from "@/lib/docs/format";
import { addJobChange, addNote, createEmployee, employeeFor, importEmployees, revealKyc, saveKyc, updateEmployee } from "@/lib/hr/service";

const str = (f: FormData, k: string): string => (typeof f.get(k) === "string" ? String(f.get(k)) : "");
const raw = (f: FormData): Record<string, string> => Object.fromEntries([...f.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;
const firstError = (e: EmployeeErrors): string => Object.values(e).join(". ");

export async function createEmployeeAction(_: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireCan("employees.manage");
  const p = parseEmployee(raw(form), { allowSalary: can(ctx.role, "employees.salary") });
  if (!p.ok) return { error: firstError(p.errors) };
  const status = str(form, "status") === "ONBOARDING" ? "ONBOARDING" : "ACTIVE";
  const res = await createEmployee(db, ctx, str(form, "clientId"), p.data, status);
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "employee.create", "Employee", res.id, { clientId: str(form, "clientId") });
  revalidatePath("/app/employees");
  redirect(`/app/employees/${res.id}`);
}

export async function updateEmployeeAction(id: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireCan("employees.manage");
  const p = parseEmployee(raw(form), { allowSalary: false });
  if (!p.ok) return { error: firstError(p.errors) };
  const res = await updateEmployee(db, ctx, id, p.data);
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "employee.update", "Employee", id);
  revalidatePath(`/app/employees/${id}`);
  return { ok: "Saved." };
}

export async function setStatusAction(id: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireCan("employees.manage");
  const e = await employeeFor(db, ctx, id);
  if (!e) return { error: "Employee not found" };
  const to = str(form, "status");
  if (to !== "ONBOARDING" && to !== "ACTIVE") return { error: "Choose Onboarding or Active" };
  if (e.status === "ON_NOTICE" || e.status === "EXITED") return { error: "This person's status follows their exit. Change it from the exit screen." };
  await db.employee.update({ where: { id }, data: { status: to } });
  await audit(ctx.consultancyId, ctx.userId, "employee.status", "Employee", id, { from: e.status, to });
  revalidatePath(`/app/employees/${id}`);
  return { ok: "Status changed." };
}

export async function importEmployeesAction(_: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireCan("employees.manage");
  const clientId = str(form, "clientId");
  if (!(await getClientFor(ctx, clientId))) return { error: "Pick a client" };
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a CSV file" };
  if (file.size > 1_000_000) return { error: "The file is over 1 MB. Split it and import in parts." };
  const existing = (await db.employee.findMany({ where: { clientId, empCode: { not: null } }, select: { empCode: true } })).map((e) => e.empCode!);
  const r = readEmployeeCsv(await file.text(), { allowSalary: can(ctx.role, "employees.salary"), existingCodes: existing });
  if (r.fatal) return { error: r.fatal };
  const notes = [
    r.unknownColumns.length ? `Ignored columns: ${r.unknownColumns.join(", ")}.` : "",
    r.ignoredSalary ? "Salary column ignored: only admins can import pay." : "",
    ...r.errors.slice(0, 15).map((e) => `Row ${e.line}: ${e.message}`),
    r.errors.length > 15 ? `…and ${r.errors.length - 15} more rows with problems.` : "",
  ].filter(Boolean);
  if (form.get("check") === "on") return { ok: `Check only: ${r.rows.length} row${r.rows.length === 1 ? "" : "s"} ready to import, ${r.errors.length} with problems. Nothing was saved.${notes.length ? "\n" + notes.join("\n") : ""}` };
  if (r.rows.length === 0) return { error: `Nothing could be imported.${notes.length ? "\n" + notes.join("\n") : ""}` };
  const res = await importEmployees(db, ctx, clientId, r.rows.map((x) => x.data));
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "employee.import", "Client", clientId, { created: res.created, skipped: r.errors.length });
  revalidatePath("/app/employees");
  return { ok: `Imported ${res.created} employee${res.created === 1 ? "" : "s"}. ${r.errors.length} row${r.errors.length === 1 ? "" : "s"} skipped.${notes.length ? "\n" + notes.join("\n") : ""}` };
}

export async function addJobChangeAction(id: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireCan("employees.manage");
  let annualCtc: number | null = null;
  if (can(ctx.role, "employees.salary") && str(form, "annualCtc").trim()) {
    const n = parseAmount(str(form, "annualCtc"));
    if (n === null) return { error: "Enter the yearly amount in rupees, like 600000" };
    annualCtc = Math.round(n);
  }
  const res = await addJobChange(db, ctx, id, { effectiveFrom: str(form, "effectiveFrom"), designation: str(form, "designation"), department: str(form, "department"), managerId: str(form, "managerId"), annualCtc, note: str(form, "note") });
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "employee.job_change", "Employee", id, { payChanged: annualCtc !== null });
  revalidatePath(`/app/employees/${id}`);
  return { ok: "Change recorded." };
}

export async function addNoteAction(id: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireCan("employees.manage");
  const res = await addNote(db, ctx, id, str(form, "body"));
  if (!res.ok) return { error: res.error };
  revalidatePath(`/app/employees/${id}`);
  return { ok: "Note added." };
}

export async function saveKycAction(id: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireCan("employees.manage");
  const res = await saveKyc(db, ctx, id, { pan: str(form, "pan"), aadhaar: str(form, "aadhaar"), bank: str(form, "bank"), ifsc: str(form, "ifsc"), bankName: str(form, "bankName"), uan: str(form, "uan"), esi: str(form, "esi"), clear: form.getAll("clear").map(String) });
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "employee.kyc_update", "Employee", id);
  revalidatePath(`/app/employees/${id}`);
  return { ok: "Saved. Sensitive numbers are stored encrypted." };
}

export async function revealKycAction(id: string, field: "pan" | "aadhaar" | "bank", _: FormState): Promise<FormState> {
  const ctx = await requireCan("employees.reveal");
  const res = await revealKyc(db, ctx, id, field);
  await audit(ctx.consultancyId, ctx.userId, "employee.reveal", "Employee", id, { field, ok: res.ok });
  return res.ok ? { ok: res.value } : { error: res.error };
}

export async function removeNoteAction(noteId: string): Promise<void> {
  const ctx = await requireCan("employees.manage");
  const n = await db.employeeNote.findFirst({ where: { id: noteId, employee: { client: { consultancyId: ctx.consultancyId } } }, select: { id: true, employeeId: true } });
  if (!n || !(await employeeFor(db, ctx, n.employeeId))) return;
  await db.employeeNote.delete({ where: { id: n.id } });
  revalidatePath(`/app/employees/${n.employeeId}`);
}

