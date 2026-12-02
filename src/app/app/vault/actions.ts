"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { clientScope, requireCan } from "@/lib/auth/context";
import { audit } from "@/lib/audit";
import type { FormState } from "@/components/action-form";
import { baseUrl } from "@/lib/team/url";
import { addDocument, addVersion, binDoc, createVaultLink, purgeDoc, restoreDoc, updateDoc, type UploadedFile } from "@/lib/vault/service";

const str = (f: FormData, k: string): string => (typeof f.get(k) === "string" ? String(f.get(k)) : "");

async function fileOf(form: FormData): Promise<UploadedFile | null> {
  const f = form.get("file");
  if (!(f instanceof File) || f.size === 0) return null;
  return { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) };
}

const refresh = (docId?: string) => {
  revalidatePath("/app/vault");
  if (docId) revalidatePath(`/app/vault/${docId}`);
};

export async function uploadDocAction(clientId: string, employeeId: string | null, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireCan("vault.manage");
  const file = await fileOf(form);
  if (!file) return { error: "Choose a file" };
  const res = await addDocument(db, ctx, { clientId, employeeId: employeeId || str(form, "employeeId") || null, category: str(form, "category"), title: str(form, "title"), period: str(form, "period"), expiresOn: str(form, "expiresOn"), clientVisible: form.get("clientVisible") === "on", file });
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "vault.upload", "VaultDoc", res.id, { clientId });
  refresh();
  if (employeeId) revalidatePath(`/app/employees/${employeeId}`);
  return { ok: "Uploaded." };
}

export async function newVersionAction(docId: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireCan("vault.manage");
  const file = await fileOf(form);
  if (!file) return { error: "Choose a file" };
  const res = await addVersion(db, ctx, docId, file, str(form, "note"));
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "vault.replace", "VaultDoc", docId, { version: res.version });
  refresh(docId);
  return { ok: `Saved as version ${res.version}. Earlier versions are kept.` };
}

export async function updateDocAction(docId: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireCan("vault.manage");
  const res = await updateDoc(db, ctx, docId, { title: str(form, "title"), category: str(form, "category"), expiresOn: str(form, "expiresOn"), clientVisible: form.get("clientVisible") === "on" });
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "vault.update", "VaultDoc", docId);
  refresh(docId);
  return { ok: "Saved." };
}

export async function binAction(docId: string): Promise<void> {
  const ctx = await requireCan("vault.manage");
  const res = await binDoc(db, ctx, docId);
  if (res.ok) await audit(ctx.consultancyId, ctx.userId, "vault.bin", "VaultDoc", docId);
  refresh(docId);
}

export async function restoreAction(docId: string): Promise<void> {
  const ctx = await requireCan("vault.manage");
  const res = await restoreDoc(db, ctx, docId);
  if (res.ok) await audit(ctx.consultancyId, ctx.userId, "vault.restore", "VaultDoc", docId);
  refresh(docId);
}

export async function purgeAction(docId: string): Promise<void> {
  const ctx = await requireCan("vault.purge");
  const res = await purgeDoc(db, ctx, docId);
  if (res.ok) await audit(ctx.consultancyId, ctx.userId, "vault.purge", "VaultDoc", docId);
  refresh();
}

export async function createLinkAction(docId: string, _: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireCan("vault.manage");
  const res = await createVaultLink(db, ctx, docId, Number(form.get("days")), str(form, "label"));
  if (!res.ok) return { error: res.error };
  await audit(ctx.consultancyId, ctx.userId, "vault.link_create", "VaultDoc", docId, { expiresAt: res.expiresAt.toISOString() });
  refresh(docId);
  return { ok: `${await baseUrl()}/v/${res.token}\nShown only now. Valid until ${res.expiresAt.toISOString().slice(0, 10)}.` };
}

export async function revokeLinkAction(linkId: string): Promise<void> {
  const ctx = await requireCan("vault.manage");
  const link = await db.vaultLink.findFirst({ where: { id: linkId, doc: { consultancyId: ctx.consultancyId } }, include: { doc: { select: { id: true, clientId: true } } } });
  if (!link) return;
  const ok = await db.vaultDoc.findFirst({ where: { id: link.doc.id, consultancyId: ctx.consultancyId, client: clientScope(ctx) }, select: { id: true } });
  if (!ok) return;
  await db.vaultLink.update({ where: { id: link.id }, data: { revokedAt: new Date() } });
  await audit(ctx.consultancyId, ctx.userId, "vault.link_revoke", "VaultDoc", link.doc.id);
  refresh(link.doc.id);
}

