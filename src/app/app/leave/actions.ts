"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireCan } from "@/lib/auth/context";
import { audit } from "@/lib/audit";
import type { FormState } from "@/components/action-form";
import { baseUrl } from "@/lib/team/url";
import { moduleOn } from "@/lib/hr/gate";
import { employeeFor } from "@/lib/hr/service";
import {
  addFixedHolidays, addHolidays, adjustBalance, cancelRequest, copyHolidays, createLeaveLink, decide, deleteHoliday, enterRequest, leaveLink, queueLeaveLink, removeLeaveType, revokeLeaveLinks, saveLeaveType, saveSettings, uploadAttendance, useStandardTypes,
} from "@/lib/hr/leave-service";
import type { UploadedFile } from "@/lib/vault/service";

const str = (f: FormData, k: string): string => (typeof f.get(k) === "string" ? String(f.get(k)) : "");

async function gate(employeeId?: string) {
  const ctx = await requireCan("employees.manage");
  const e = employeeId ? await employeeFor(db, ctx, employeeId) : null;
  if (!(await moduleOn(ctx, "leave", e?.clientId))) throw new Error("Leave and holidays is switched off");
  return { ctx, e };
}

const refresh = (employeeId?: string) => {
  revalidatePath("/app/leave");
  revalidatePath("/app/leave/calendar");
  revalidatePath("/app/leave/summary");
  if (employeeId) revalidatePath(`/app/employees/${employeeId}/leave`);
};

// ── Requests ─────────────────────────────────────────────────────────────────

export async function enterRequestAction(employeeId: string | null, _: FormState, form: FormData): Promise<FormState> {
  const id = employeeId ?? str(form, "employeeId");
  const { ctx } = await gate(id);
  if (!id) return { error: "Choose the employee" };
  const res = await enterRequest(db, ctx, id, { leaveTypeId: str(form, "leaveTypeId"), from: str(form, "from"), to: str(form, "to"), half: str(form, "half"), reason: str(form, "reason") }, form.get("approveNow") === "on");
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "leave.enter", "LeaveRequest", res.id, { employeeId: id, days: res.days, approved: form.get("approveNow") === "on" });
  refresh(id);
  return { ok: form.get("approveNow") === "on" ? `Approved: ${res.days} day${res.days === 1 ? "" : "s"} taken off the balance.` : `Saved: ${res.days} day${res.days === 1 ? "" : "s"}, waiting for approval.` };
}

export async function approveAction(requestId: string, _: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await gate();
  const res = await decide(db, ctx, requestId, "APPROVED", str(form, "note"));
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "leave.approve", "LeaveRequest", requestId);
  refresh(res.employeeId);
  return { ok: "Approved." };
}

export async function rejectAction(requestId: string, _: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await gate();
  const res = await decide(db, ctx, requestId, "REJECTED", str(form, "note"));
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "leave.reject", "LeaveRequest", requestId);
  refresh(res.employeeId);
  return { ok: "Rejected." };
}

export async function cancelAction(requestId: string): Promise<void> {
  const { ctx } = await gate();
  const res = await cancelRequest(db, ctx, requestId);
  if (res.ok) { await audit(ctx.consultancyId, ctx.userId, "leave.cancel", "LeaveRequest", requestId); refresh(res.employeeId); }
}

export async function adjustAction(employeeId: string, _: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await gate(employeeId);
  const days = Number(str(form, "days").replace(/\s+/g, ""));
  const res = await adjustBalance(db, ctx, employeeId, str(form, "leaveTypeId"), days, str(form, "note"));
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "leave.adjust", "Employee", employeeId, { leaveTypeId: str(form, "leaveTypeId"), days });
  refresh(employeeId);
  return { ok: "Balance changed. The change is in the ledger." };
}

// ── The employee's link ──────────────────────────────────────────────────────

export async function makeLinkAction(employeeId: string, _: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await gate(employeeId);
  const res = await createLeaveLink(db, ctx, employeeId, Number(str(form, "days")) || 90);
  if (!res.ok) return { error: res.error };
  const base = await baseUrl();
  let sent = "";
  if (form.get("send") === "on") {
    const via = await queueLeaveLink({ ctx, employee: res.employee, token: res.token, base, expiresAt: res.expiresAt });
    sent = via ? `\nSent by ${via}.` : "\nNothing could be sent (no phone or email, or messages are switched off for this client): copy the link instead.";
  }
  await audit(ctx.consultancyId, ctx.userId, "leave.link", "Employee", employeeId);
  refresh(employeeId);
  return { ok: `Link ready: ${leaveLink(base, res.token)}${sent}` };
}

export async function revokeLinkAction(employeeId: string): Promise<void> {
  const { ctx } = await gate(employeeId);
  const res = await revokeLeaveLinks(db, ctx, employeeId);
  if (res.ok) { await audit(ctx.consultancyId, ctx.userId, "leave.link_withdrawn", "Employee", employeeId); refresh(employeeId); }
}

// ── Policy ───────────────────────────────────────────────────────────────────

export async function saveSettingsAction(clientId: string, _: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await gate();
  const res = await saveSettings(db, ctx, clientId, Number(str(form, "yearStartMonth")), form.getAll("weekOff").map((v) => Number(v)));
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "leave.settings", "Client", clientId);
  revalidatePath("/app/leave/policy");
  refresh();
  return { ok: "Saved." };
}

export async function useStandardTypesAction(clientId: string): Promise<void> {
  const { ctx } = await gate();
  const res = await useStandardTypes(db, ctx, clientId);
  if (res.ok) { await audit(ctx.consultancyId, ctx.userId, "leave.types", "Client", clientId, { standard: true }); revalidatePath("/app/leave/policy"); }
}

export async function saveTypeAction(clientId: string, typeId: string | null, _: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await gate();
  const raw = Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;
  raw.paid = form.get("paid") === "on" ? "on" : "off";
  raw.active = form.get("active") === "on" || !typeId ? "on" : "off";
  const res = await saveLeaveType(db, ctx, clientId, typeId, raw);
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "leave.type", "Client", clientId, { code: raw.code });
  revalidatePath("/app/leave/policy");
  return { ok: "Saved. New yearly grants and monthly credits follow this from the next run (daily), or when someone's balance is next opened." };
}

export async function removeTypeAction(typeId: string): Promise<void> {
  const { ctx } = await gate();
  const res = await removeLeaveType(db, ctx, typeId);
  if (res.ok) { await audit(ctx.consultancyId, ctx.userId, "leave.type_removed", "LeaveType", typeId, { how: res.how }); revalidatePath("/app/leave/policy"); }
}

export async function addHolidaysAction(clientId: string, _: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await gate();
  const res = await addHolidays(db, ctx, clientId, str(form, "text"));
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "leave.holidays", "Client", clientId, { added: res.added });
  revalidatePath("/app/leave/policy");
  refresh();
  return { ok: `Added ${res.added}${res.skipped ? `, ${res.skipped} already there` : ""}.` };
}

export async function fixedHolidaysAction(clientId: string, _: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await gate();
  const res = await addFixedHolidays(db, ctx, clientId, Number(str(form, "year")));
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "leave.holidays", "Client", clientId, { added: res.added, fixed: true });
  revalidatePath("/app/leave/policy");
  refresh();
  return { ok: `Added ${res.added}${res.skipped ? `, ${res.skipped} already there` : ""}. Festival dates change every year: add those from the official list.` };
}

export async function copyHolidaysAction(clientId: string, _: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await gate();
  const res = await copyHolidays(db, ctx, str(form, "from"), clientId, Number(str(form, "year")));
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "leave.holidays", "Client", clientId, { added: res.added, copied: true });
  revalidatePath("/app/leave/policy");
  refresh();
  return { ok: `Copied ${res.added}${res.skipped ? `, ${res.skipped} already there` : ""}.` };
}

export async function deleteHolidayAction(holidayId: string): Promise<void> {
  const { ctx } = await gate();
  const res = await deleteHoliday(db, ctx, holidayId);
  if (res.ok) { await audit(ctx.consultancyId, ctx.userId, "leave.holiday_removed", "Holiday", holidayId); revalidatePath("/app/leave/policy"); refresh(); }
}

// ── Attendance ───────────────────────────────────────────────────────────────

export async function uploadAttendanceAction(_: FormState, form: FormData): Promise<FormState> {
  const { ctx } = await gate();
  const f = form.get("file");
  if (!(f instanceof File) || f.size === 0) return { error: "Choose a file" };
  const file: UploadedFile = { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) };
  const res = await uploadAttendance(db, ctx, str(form, "clientId"), str(form, "month"), file);
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "leave.attendance", "VaultDoc", res.id, { month: str(form, "month"), version: res.version });
  revalidatePath("/app/leave/attendance");
  revalidatePath("/app/vault");
  return { ok: res.version === 1 ? "Uploaded." : `Saved as version ${res.version}. The earlier file is kept in the vault.` };
}
