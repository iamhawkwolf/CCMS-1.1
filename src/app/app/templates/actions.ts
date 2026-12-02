"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireCan } from "@/lib/auth/context";
import { audit } from "@/lib/audit";
import { createTemplate, ensureStarters, restoreVersion, saveTemplate } from "@/lib/docs/service";
import type { TemplateIssue } from "@/lib/docs/template";

export type TemplateFormState = { error?: string; issues?: TemplateIssue[]; saved?: { version: number; changed: boolean } } | undefined;

export async function addStarterTemplates(): Promise<void> {
  const ctx = await requireCan("templates.manage");
  const n = await ensureStarters(db, ctx.consultancyId, ctx.userId);
  if (n) await audit(ctx.consultancyId, ctx.userId, "template.starters", "DocTemplate", undefined, { added: n });
  revalidatePath("/app/templates");
  redirect(`/app/templates?added=${n}`);
}

const createSchema = z.object({ name: z.string(), kind: z.enum(["OFFER", "APPOINTMENT", "EXPERIENCE", "RELIEVING", "WARNING", "INCREMENT", "OTHER"]), fromStarter: z.string().optional() });

export async function createTemplateAction(form: FormData): Promise<void> {
  const ctx = await requireCan("templates.manage");
  const p = createSchema.safeParse(Object.fromEntries(form));
  if (!p.success) redirect(`/app/templates/new?error=${encodeURIComponent("Choose a name and a kind")}`);
  const res = await createTemplate(db, ctx.consultancyId, ctx.userId, { name: p.data.name, kind: p.data.kind, fromStarter: p.data.fromStarter === "on" });
  if (!res.ok) redirect(`/app/templates/new?error=${encodeURIComponent(res.error ?? "Could not create the template")}`);
  await audit(ctx.consultancyId, ctx.userId, "template.create", "DocTemplate", res.id);
  revalidatePath("/app/templates");
  redirect(`/app/templates/${res.id}`);
}

export async function saveTemplateAction(templateId: string, _: TemplateFormState, form: FormData): Promise<TemplateFormState> {
  const ctx = await requireCan("templates.manage");
  const res = await saveTemplate(db, ctx.consultancyId, ctx.userId, templateId, { name: String(form.get("name") ?? ""), title: String(form.get("title") ?? ""), body: String(form.get("body") ?? ""), note: String(form.get("note") ?? "") });
  if (!res.ok) return { error: res.error, issues: res.issues };
  if (res.changed) await audit(ctx.consultancyId, ctx.userId, "template.save", "DocTemplate", templateId, { version: res.version });
  revalidatePath("/app/templates");
  revalidatePath(`/app/templates/${templateId}`);
  return { saved: { version: res.version, changed: res.changed } };
}

export async function restoreVersionAction(templateId: string, version: number): Promise<void> {
  const ctx = await requireCan("templates.manage");
  const res = await restoreVersion(db, ctx.consultancyId, ctx.userId, templateId, version);
  if (!res.ok) redirect(`/app/templates/${templateId}?error=${encodeURIComponent(res.error ?? "Could not restore")}`);
  await audit(ctx.consultancyId, ctx.userId, "template.restore", "DocTemplate", templateId, { from: version, to: res.version });
  revalidatePath(`/app/templates/${templateId}`);
  redirect(`/app/templates/${templateId}?restored=${version}`);
}

/** Archived templates cannot be used for new documents. Documents already made from them are untouched. */
export async function setArchivedAction(templateId: string, archive: boolean): Promise<void> {
  const ctx = await requireCan("templates.manage");
  const t = await db.docTemplate.findFirst({ where: { id: templateId, consultancyId: ctx.consultancyId } });
  if (!t) redirect("/app/templates");
  await db.docTemplate.update({ where: { id: t.id }, data: { archivedAt: archive ? new Date() : null } });
  await audit(ctx.consultancyId, ctx.userId, archive ? "template.archive" : "template.unarchive", "DocTemplate", t.id);
  revalidatePath("/app/templates");
  redirect(`/app/templates${archive ? "" : `/${t.id}`}`);
}
