"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/context";
import { audit } from "@/lib/audit";
import { saveConnection } from "@/lib/services/resume-intake";

const here = (kind: "error" | "notice", msg: string): never => redirect(`/app/settings/resumes?${kind}=${encodeURIComponent(msg)}`);
const text = (f: FormData, k: string, max = 300): string => String(f.get(k) ?? "").trim().slice(0, max);

/** T7.4: connect a client's S3-compatible bucket. Admins only. The keys are checked with a real listing, then stored encrypted. */
export async function addConnection(form: FormData): Promise<void> {
  const ctx = await requireAdmin();
  const clientId = text(form, "clientId", 60);
  if (clientId && !(await db.client.findFirst({ where: { id: clientId, consultancyId: ctx.consultancyId }, select: { id: true } }))) return here("error", "Choose one of your clients.");
  const res = await saveConnection(ctx, { name: text(form, "name", 80), endpoint: text(form, "endpoint", 200), region: text(form, "region", 40), bucket: text(form, "bucket", 80), prefix: text(form, "prefix", 200), accessKey: text(form, "accessKey", 200), secretKey: text(form, "secretKey", 400), clientId: clientId || null });
  if (!res.ok) return here("error", res.error);
  revalidatePath("/app/settings/resumes");
  here("notice", "Connected. The keys were checked and are stored encrypted.");
}

export async function removeConnection(id: string): Promise<void> {
  const ctx = await requireAdmin();
  const res = await db.storageConnection.deleteMany({ where: { id, consultancyId: ctx.consultancyId } });
  if (res.count) await audit(ctx.consultancyId, ctx.userId, "storage.disconnect", "StorageConnection", id);
  revalidatePath("/app/settings/resumes");
  here("notice", "Disconnected. The keys were deleted.");
}

/** T7.7: allow or stop keeping the consultants' corrections as examples. */
export async function setKeepCorrections(form: FormData): Promise<void> {
  const ctx = await requireAdmin();
  const on = form.get("keep") === "yes";
  await db.consultancy.update({ where: { id: ctx.consultancyId }, data: { keepCorrections: on } });
  await audit(ctx.consultancyId, ctx.userId, "resume.keep_corrections", "Consultancy", ctx.consultancyId, { on });
  revalidatePath("/app/settings/resumes");
  here("notice", on ? "Corrections will be kept as examples." : "Corrections are no longer kept.");
}

/** Forget the corrections kept so far. */
export async function clearCorrections(): Promise<void> {
  const ctx = await requireAdmin();
  const res = await db.resumeCorrection.deleteMany({ where: { consultancyId: ctx.consultancyId } });
  await audit(ctx.consultancyId, ctx.userId, "resume.clear_corrections", "Consultancy", ctx.consultancyId, { removed: res.count });
  here("notice", `Deleted ${res.count} kept correction${res.count === 1 ? "" : "s"}.`);
}
