"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getClientFor, requireCan } from "@/lib/auth/context";
import { audit } from "@/lib/audit";
import { createDocLink, generateDocument } from "@/lib/docs/service";
import { baseUrl } from "@/lib/team/url";

export type DocFormState = { error?: string; errors?: Record<string, string>; values?: Record<string, string> } | undefined;
export type LinkFormState = { error?: string; link?: string; expiresOn?: string } | undefined;

export async function createDocumentAction(templateId: string, clientId: string, _: DocFormState, form: FormData): Promise<DocFormState> {
  const ctx = await requireCan("documents.create");
  if (!(await getClientFor(ctx, clientId))) return { error: "That client was not found" };
  const values: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (k.startsWith("f:") && typeof v === "string") values[k.slice(2)] = v;

  let res;
  try {
    res = await generateDocument(db, ctx, { clientId, templateId, values });
  } catch (e) {
    console.error("[documents] generate failed:", e instanceof Error ? e.message : e);
    return { error: e instanceof Error && /storage/i.test(e.message) ? e.message : "The document could not be made. Try again, and tell us if it keeps happening.", values };
  }
  if (!res.ok) return { error: res.error, errors: res.errors, values };
  await audit(ctx.consultancyId, ctx.userId, "document.create", "GeneratedDoc", res.id, { templateId, clientId });
  revalidatePath("/app/documents");
  redirect(`/app/documents/${res.id}${res.warnings.length ? `?warn=${encodeURIComponent(res.warnings.join(" "))}` : ""}`);
}

export async function createLinkAction(docId: string, _: LinkFormState, form: FormData): Promise<LinkFormState> {
  const ctx = await requireCan("documents.create");
  const doc = await db.generatedDoc.findFirst({ where: { id: docId, consultancyId: ctx.consultancyId }, select: { clientId: true } });
  if (!doc || !(await getClientFor(ctx, doc.clientId))) return { error: "Document not found" };
  const res = await createDocLink(db, ctx, docId, Number(form.get("days")));
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "document.link_create", "GeneratedDoc", docId, { expiresAt: res.expiresAt.toISOString() });
  revalidatePath(`/app/documents/${docId}`);
  return { link: `${await baseUrl()}/d/${res.token}`, expiresOn: res.expiresAt.toISOString() };
}

export async function revokeLinkAction(linkId: string): Promise<void> {
  const ctx = await requireCan("documents.create");
  const link = await db.docLink.findFirst({ where: { id: linkId, doc: { consultancyId: ctx.consultancyId } }, include: { doc: { select: { id: true, clientId: true } } } });
  if (!link || !(await getClientFor(ctx, link.doc.clientId))) return;
  await db.docLink.update({ where: { id: link.id }, data: { revokedAt: new Date() } });
  await audit(ctx.consultancyId, ctx.userId, "document.link_revoke", "GeneratedDoc", link.doc.id);
  revalidatePath(`/app/documents/${link.doc.id}`);
}
