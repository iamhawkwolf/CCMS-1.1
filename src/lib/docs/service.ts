// Documents, database side (T4): template versions, building a letter's data, making and storing the PDF, expiring links.
import type { DocKind, PrismaClient } from "@prisma/client";
import { STATES } from "@/lib/compliance/rules";
import { getStore, type FileStore } from "@/lib/storage";
import { hashToken, newToken } from "@/lib/team/invites";
import { parseBlocks, parseInline, plain } from "./blocks";
import { fieldDef, isAuto, sampleData } from "./fields";
import { renderPdf, type PdfImage } from "./pdf";
import { checkValue, cleanValue, linkExpiry, pdfFileName } from "./rules";
import { STARTERS } from "./starters";
import { renderText, usedFields, validateTemplate, type TemplateIssue } from "./template";

type Db = PrismaClient;

export const todayIso = (now = new Date()): string => new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);

// ── Templates ────────────────────────────────────────────────────────────────

/** Adds any starter the consultancy does not have yet (matched by name). Returns how many were added. */
export async function ensureStarters(db: Db, consultancyId: string, userId: string): Promise<number> {
  const have = new Set((await db.docTemplate.findMany({ where: { consultancyId }, select: { name: true } })).map((t) => t.name));
  let added = 0;
  for (const s of STARTERS) {
    if (have.has(s.name)) continue;
    await db.docTemplate.create({ data: { consultancyId, kind: s.kind, name: s.name, createdById: userId, versions: { create: { version: 1, title: s.title, body: s.body, note: "Starter template", createdById: userId } } } });
    added++;
  }
  return added;
}

export type Saved<T = object> = ({ ok: true } & T) | { ok: false; error?: string; issues?: TemplateIssue[] };

export async function createTemplate(db: Db, consultancyId: string, userId: string, input: { name: string; kind: DocKind; fromStarter: boolean }): Promise<Saved<{ id: string }>> {
  const name = input.name.trim();
  if (name.length < 2) return { ok: false, error: "Give the template a name" };
  if (name.length > 80) return { ok: false, error: "The name is too long" };
  if (await db.docTemplate.findFirst({ where: { consultancyId, name, archivedAt: null }, select: { id: true } })) return { ok: false, error: "You already have a template with that name" };
  const starter = input.fromStarter ? STARTERS.find((s) => s.kind === input.kind) : undefined;
  const title = starter?.title ?? name;
  const body = starter?.body ?? "{{#if letter.refNo}}\n>> Ref: {{letter.refNo}}\n{{/if}}\n>> Date: {{letter.date}}\n\nDear {{employee.name}},\n\nWrite your letter here.\n\nYours sincerely,\n\n[[signature]]";
  const t = await db.docTemplate.create({ data: { consultancyId, kind: input.kind, name, createdById: userId, versions: { create: { version: 1, title, body, note: starter ? "Copied from the starter template" : "First version", createdById: userId } } } });
  return { ok: true, id: t.id };
}

/**
 * Saves the title and body as a new version when they differ from the current one. Old versions are never changed.
 * Returns the version number now current.
 */
export async function saveTemplate(db: Db, consultancyId: string, userId: string, templateId: string, input: { name?: string; title: string; body: string; note?: string }): Promise<Saved<{ version: number; changed: boolean }>> {
  const t = await db.docTemplate.findFirst({ where: { id: templateId, consultancyId }, include: { versions: { orderBy: { version: "desc" }, take: 1 } } });
  if (!t) return { ok: false, error: "Template not found" };
  const title = input.title.replace(/\r\n?/g, "\n").trim();
  const body = input.body.replace(/\r\n?/g, "\n").replace(/\s+$/, "");
  const issues = validateTemplate(title, body);
  if (issues.length) return { ok: false, issues };
  const name = input.name?.trim();
  if (name !== undefined && (name.length < 2 || name.length > 80)) return { ok: false, error: "The name needs 2 to 80 characters" };
  if (name && name !== t.name && (await db.docTemplate.findFirst({ where: { consultancyId, name, archivedAt: null, id: { not: t.id } }, select: { id: true } }))) return { ok: false, error: "You already have a template with that name" };

  const cur = t.versions[0]!;
  const nameChanged = !!name && name !== t.name;
  if (cur.title === title && cur.body === body) {
    if (nameChanged) await db.docTemplate.update({ where: { id: t.id }, data: { name } });
    return { ok: true, version: cur.version, changed: false };
  }
  const next = cur.version + 1;
  try {
    await db.$transaction([
      db.docTemplateVersion.create({ data: { templateId: t.id, version: next, title, body, note: input.note?.trim().slice(0, 200) || null, createdById: userId } }),
      db.docTemplate.update({ where: { id: t.id }, data: { currentVersion: next, ...(nameChanged ? { name } : {}) } }),
    ]);
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return { ok: false, error: "Someone else saved this template at the same moment. Reload and try again." };
    throw e;
  }
  return { ok: true, version: next, changed: true };
}

/** Makes an old version current again by saving a copy of it as a new version (history is never rewritten). */
export async function restoreVersion(db: Db, consultancyId: string, userId: string, templateId: string, version: number): Promise<Saved<{ version: number }>> {
  const old = await db.docTemplateVersion.findFirst({ where: { templateId, version, template: { consultancyId } } });
  if (!old) return { ok: false, error: "Version not found" };
  const res = await saveTemplate(db, consultancyId, userId, templateId, { title: old.title, body: old.body, note: `Restored version ${version}` });
  return res.ok ? { ok: true, version: res.version } : res;
}

// ── Building a letter ────────────────────────────────────────────────────────

interface Ctx { consultancyId: string; userId: string }

export async function loadImage(store: FileStore, key: string | null, type: string | null): Promise<PdfImage | null> {
  if (!key || !type) return null;
  const bytes = await store.get(key).catch(() => null);
  if (!bytes) return null;
  const kind = type === "image/png" ? "png" : type === "image/jpeg" ? "jpeg" : type === "image/webp" ? "webp" : null;
  return kind ? { bytes: new Uint8Array(bytes), kind } : null;
}

/** Values the app knows: consultancy, signer, client and today. */
function autoValues(c: { name: string; address: string | null; contactEmail: string | null; contactPhone: string | null; gstin: string | null; pan: string | null }, signerName: string, client: { name: string; address: string | null; state: string; gstin: string | null } | null, now: Date): Record<string, string> {
  return {
    today: todayIso(now),
    "consultancy.name": c.name, "consultancy.address": c.address ?? "", "consultancy.email": c.contactEmail ?? "", "consultancy.phone": c.contactPhone ?? "", "consultancy.gstin": c.gstin ?? "", "consultancy.pan": c.pan ?? "",
    "signer.name": signerName,
    "client.name": client?.name ?? "", "client.address": client?.address ?? "", "client.state": client ? (STATES[client.state] ?? client.state) : "", "client.gstin": client?.gstin ?? "",
  };
}

/** The heading as plain text: values were escaped for the layout reader, so read them back the same way the body is. */
const headingText = (template: string, data: Record<string, string>): string => plain(parseInline(renderText(template, data).text)).replace(/\s+/g, " ").trim();

export const defaultFor = (path: string, now = new Date()): string => fieldDef(path).default ?? (path === "letter.date" ? todayIso(now) : "");

export interface FormField { path: string; label: string; type: ReturnType<typeof fieldDef>["type"]; required: boolean; value: string }

/** The boxes to show for a template: every field that is not filled in automatically. */
export function inputFields(title: string, body: string, values: Record<string, string> = {}, now = new Date()): FormField[] {
  return usedFields(title, body).filter((u) => !isAuto(u.path)).map((u) => {
    const d = fieldDef(u.path);
    return { path: u.path, label: d.label, type: d.type, required: u.required, value: values[u.path] ?? defaultFor(u.path, now) };
  });
}

export type Generated = { ok: true; id: string; warnings: string[]; pages: number } | { ok: false; errors: Record<string, string>; error?: string };

export async function generateDocument(db: Db, ctx: Ctx, input: { clientId: string; templateId: string; values: Record<string, string>; now?: Date; store?: FileStore }): Promise<Generated> {
  const now = input.now ?? new Date();
  const [consultancy, signer, client, template] = await Promise.all([
    db.consultancy.findUniqueOrThrow({ where: { id: ctx.consultancyId } }),
    db.user.findUniqueOrThrow({ where: { id: ctx.userId } }),
    db.client.findFirst({ where: { id: input.clientId, consultancyId: ctx.consultancyId } }),
    db.docTemplate.findFirst({ where: { id: input.templateId, consultancyId: ctx.consultancyId, archivedAt: null } }),
  ]);
  if (!client) return { ok: false, errors: {}, error: "Pick a client" };
  if (!template) return { ok: false, errors: {}, error: "That template was not found" };
  const version = await db.docTemplateVersion.findUniqueOrThrow({ where: { templateId_version: { templateId: template.id, version: template.currentVersion } } });

  const uses = usedFields(version.title, version.body);
  const data: Record<string, string> = autoValues(consultancy, signer.name, client, now);
  const errors: Record<string, string> = {};
  for (const u of uses) {
    if (isAuto(u.path)) continue;
    const def = fieldDef(u.path);
    const v = cleanValue(input.values[u.path] ?? defaultFor(u.path, now), def.type === "longtext");
    const bad = checkValue(def, v);
    if (bad) errors[u.path] = bad;
    else if (!v && u.required) errors[u.path] = "Fill this in";
    data[u.path] = v;
  }
  // A letter must not go out with an empty heading block just because the account has not filled in a detail.
  for (const u of uses) if (u.required && isAuto(u.path) && !data[u.path]) errors[u.path] = `Not set on your account or the client (${fieldDef(u.path).label})`;
  if (Object.keys(errors).length) return { ok: false, errors };

  const title = headingText(version.title, data);
  const text = renderText(version.body, data).text;
  const store = input.store ?? getStore();
  const [logo, sigImage] = await Promise.all([loadImage(store, consultancy.logoKey, consultancy.logoType), loadImage(store, signer.signatureKey, signer.signatureType)]);
  const pdf = await renderPdf({
    title,
    blocks: parseBlocks(text),
    brand: { name: consultancy.name, address: consultancy.address, contact: [consultancy.contactEmail, consultancy.contactPhone].filter(Boolean).join(" · ") || null, color: consultancy.brandColor },
    logo,
    signature: { image: sigImage, name: signer.name, title: data["signer.title"] || null },
    ref: data["letter.refNo"] || null,
    createdAt: now,
  });

  const id = crypto.randomUUID().replace(/-/g, "");
  const key = `documents/${ctx.consultancyId}/${id}.pdf`;
  await store.put(key, Buffer.from(pdf.bytes), "application/pdf");
  try {
    const used = Object.fromEntries(uses.map((u) => [u.path, data[u.path] ?? ""]));
    await db.generatedDoc.create({ data: { id, consultancyId: ctx.consultancyId, clientId: client.id, templateId: template.id, versionId: version.id, title, fileName: pdfFileName(title, client.name), fileKey: key, size: pdf.bytes.length, values: used, createdById: ctx.userId, createdAt: now } });
  } catch (e) {
    await store.delete(key).catch(() => undefined);
    throw e;
  }
  return { ok: true, id, warnings: pdf.warnings, pages: pdf.pages };
}

/** A PDF of an unsaved draft with sample values, using the real letterhead and the signer's own signature. */
export async function previewPdf(db: Db, ctx: Ctx, title: string, body: string, store: FileStore = getStore()): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; issues: TemplateIssue[] }> {
  const issues = validateTemplate(title, body);
  if (issues.length) return { ok: false, issues };
  const [consultancy, signer] = await Promise.all([db.consultancy.findUniqueOrThrow({ where: { id: ctx.consultancyId } }), db.user.findUniqueOrThrow({ where: { id: ctx.userId } })]);
  const uses = usedFields(title, body);
  const data = { ...sampleData(uses.map((u) => u.path)), ...autoValues(consultancy, signer.name, null, new Date()) };
  for (const k of ["client.name", "client.address", "client.state", "client.gstin"]) data[k] = fieldDef(k).sample;
  for (const k of ["consultancy.address", "consultancy.email", "consultancy.phone", "consultancy.gstin", "consultancy.pan"]) if (!data[k]) data[k] = fieldDef(k).sample;
  const [logo, sigImage] = await Promise.all([loadImage(store, consultancy.logoKey, consultancy.logoType), loadImage(store, signer.signatureKey, signer.signatureType)]);
  const pdf = await renderPdf({
    title: headingText(title, data) + " (preview)",
    blocks: parseBlocks(renderText(body, data).text),
    brand: { name: consultancy.name, address: consultancy.address, contact: [consultancy.contactEmail, consultancy.contactPhone].filter(Boolean).join(" · ") || null, color: consultancy.brandColor },
    logo,
    signature: { image: sigImage, name: signer.name, title: data["signer.title"] || null },
    ref: data["letter.refNo"] || null,
    createdAt: new Date(),
  });
  return { ok: true, bytes: pdf.bytes };
}

// ── Links ────────────────────────────────────────────────────────────────────

export async function createDocLink(db: Db, ctx: Ctx, docId: string, days: number, now = new Date()): Promise<{ ok: true; token: string; expiresAt: Date } | { ok: false; error: string }> {
  if (![1, 7, 30].includes(days)) return { ok: false, error: "Choose 1, 7 or 30 days" };
  const doc = await db.generatedDoc.findFirst({ where: { id: docId, consultancyId: ctx.consultancyId }, select: { id: true } });
  if (!doc) return { ok: false, error: "Document not found" };
  const token = newToken();
  const expiresAt = linkExpiry(now, days);
  await db.docLink.create({ data: { docId, tokenHash: hashToken(token), expiresAt, createdById: ctx.userId } });
  return { ok: true, token, expiresAt };
}

/** Finds the document behind a link if the link is still good, and counts the view. */
export async function openDocLink(db: Db, token: string, now = new Date()) {
  if (!token || token.length > 200) return null;
  const link = await db.docLink.findUnique({ where: { tokenHash: hashToken(token) }, include: { doc: { select: { id: true, fileKey: true, fileName: true, consultancyId: true } } } });
  if (!link || link.revokedAt || link.expiresAt.getTime() <= now.getTime()) return null;
  await db.docLink.update({ where: { id: link.id }, data: { viewCount: { increment: 1 }, lastViewedAt: now } });
  return { doc: link.doc, linkId: link.id };
}
