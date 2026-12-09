// The document vault, database side (T14). Staff reach documents through clientScope; client users only through
// clientVisibleWhere (their own company, documents marked visible, never in the bin).
import type { Prisma, PrismaClient } from "@prisma/client";
import { clientScope, getClientFor, type Ctx } from "@/lib/auth/context";
import { getStore, type FileStore } from "@/lib/storage";
import { hashToken, newToken } from "@/lib/team/invites";
import { parseDateInput } from "@/lib/hr/dates";
import { linkExpiry } from "@/lib/docs/rules";
import { CATEGORY_LABEL, MAX_FILE_BYTES, FILE_TYPES_HELP, canBeClientVisible, detectFile, isCategory, safeFileName, storageKey, type VaultCat } from "./rules";

type Db = PrismaClient;
export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
export interface UploadedFile { name: string; bytes: Uint8Array }

/** Staff: documents of clients they may see. */
export const staffDocWhere = (ctx: Ctx, extra: Prisma.VaultDocWhereInput = {}): Prisma.VaultDocWhereInput => ({ consultancyId: ctx.consultancyId, client: clientScope(ctx), ...extra });

/** A client user: their company's documents that were marked visible, and only those. */
export const clientVisibleWhere = (clientId: string): Prisma.VaultDocWhereInput => ({ clientId, clientVisible: true, deletedAt: null });

export function checkFile(file: UploadedFile): Result<{ ext: string; contentType: string; fileName: string }> {
  if (file.bytes.length === 0) return { ok: false, error: "Choose a file" };
  if (file.bytes.length > MAX_FILE_BYTES) return { ok: false, error: "That file is over 4 MB. Compress it or split it." };
  const kind = detectFile(file.name, file.bytes);
  if (!kind) return { ok: false, error: `That file type is not accepted. Use ${FILE_TYPES_HELP}.` };
  return { ok: true, ext: kind.ext, contentType: kind.contentType, fileName: safeFileName(file.name, kind.ext) };
}

export interface NewDoc {
  consultancyId: string; clientId: string; employeeId: string | null; category: VaultCat; title: string; period?: string | null; expiresOn?: Date | null; clientVisible?: boolean;
  createdById: string | null; createdByLabel?: string | null; file: UploadedFile; note?: string | null; requestId?: string | null; requestKey?: string | null;
}

/** Stores the file, then the rows; if the rows fail the file is removed again. Used by staff and by the employee upload link. */
export async function storeNewDoc(db: Db, p: NewDoc, store: FileStore = getStore()): Promise<Result<{ id: string }>> {
  const f = checkFile(p.file);
  if (!f.ok) return f;
  const title = p.title.replace(/\s+/g, " ").trim() || `${CATEGORY_LABEL[p.category]}: ${f.fileName.replace(/\.[^.]+$/, "")}`;
  if (title.length > 150) return { ok: false, error: "The title is too long (150 characters at most)" };
  const id = crypto.randomUUID().replace(/-/g, "");
  const key = storageKey(p.consultancyId, id, 1, f.ext);
  await store.put(key, Buffer.from(p.file.bytes), f.contentType);
  try {
    await db.vaultDoc.create({
      data: {
        id, consultancyId: p.consultancyId, clientId: p.clientId, employeeId: p.employeeId, category: p.category, title, period: p.period ?? null, expiresOn: p.expiresOn ?? null,
        clientVisible: !!p.clientVisible && canBeClientVisible(p.category), createdById: p.createdById, createdByLabel: p.createdByLabel ?? null, requestId: p.requestId ?? null, requestKey: p.requestKey ?? null,
        versions: { create: { version: 1, fileKey: key, fileName: f.fileName, contentType: f.contentType, size: p.file.bytes.length, note: p.note ?? null, uploadedById: p.createdById, uploadedByLabel: p.createdByLabel ?? null } },
      },
    });
  } catch (e) {
    await store.delete(key).catch(() => undefined);
    throw e;
  }
  return { ok: true, id };
}

export interface UploadInput { clientId: string; employeeId: string | null; category: string; title: string; period: string; expiresOn: string; clientVisible: boolean; file: UploadedFile }

export function parseUploadMeta(i: Pick<UploadInput, "category" | "period" | "expiresOn">): Result<{ category: VaultCat; period: string | null; expiresOn: Date | null }> {
  if (!isCategory(i.category)) return { ok: false, error: "Pick a category" };
  const expiresOn = parseDateInput(i.expiresOn);
  if (expiresOn === "invalid") return { ok: false, error: "Enter the expiry as a date" };
  const period = i.period.trim();
  if (period && !/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return { ok: false, error: "The month looks like 2026-11" };
  return { ok: true, category: i.category, period: period || null, expiresOn };
}

export async function addDocument(db: Db, ctx: Ctx, i: UploadInput): Promise<Result<{ id: string }>> {
  const client = await getClientFor(ctx, i.clientId);
  if (!client) return { ok: false, error: "That client was not found" };
  if (i.employeeId && !(await db.employee.findFirst({ where: { id: i.employeeId, clientId: client.id }, select: { id: true } }))) return { ok: false, error: "That employee was not found" };
  const meta = parseUploadMeta(i);
  if (!meta.ok) return meta;
  return storeNewDoc(db, { consultancyId: ctx.consultancyId, clientId: client.id, employeeId: i.employeeId, category: meta.category, title: i.title, period: meta.period, expiresOn: meta.expiresOn, clientVisible: i.clientVisible, createdById: ctx.userId, file: i.file });
}

export async function docFor(db: Db, ctx: Ctx, id: string, opts: { deleted?: boolean } = {}) {
  return db.vaultDoc.findFirst({ where: staffDocWhere(ctx, { id, ...(opts.deleted ? {} : { deletedAt: null }) }), include: { client: { select: { id: true, name: true } }, employee: { select: { id: true, name: true } }, versions: { orderBy: { version: "desc" } } } });
}

/** Saves a new file as the next version. The old files stay; every version can still be opened. */
export async function addVersion(db: Db, ctx: Ctx, docId: string, file: UploadedFile, note: string, store: FileStore = getStore()): Promise<Result<{ version: number }>> {
  const doc = await db.vaultDoc.findFirst({ where: staffDocWhere(ctx, { id: docId, deletedAt: null }), select: { id: true, currentVersion: true, consultancyId: true } });
  if (!doc) return { ok: false, error: "Document not found" };
  const f = checkFile(file);
  if (!f.ok) return f;
  const version = doc.currentVersion + 1;
  const key = storageKey(doc.consultancyId, doc.id, version, f.ext);
  await store.put(key, Buffer.from(file.bytes), f.contentType);
  try {
    await db.$transaction([
      db.vaultVersion.create({ data: { docId: doc.id, version, fileKey: key, fileName: f.fileName, contentType: f.contentType, size: file.bytes.length, note: note.trim().slice(0, 200) || null, uploadedById: ctx.userId } }),
      db.vaultDoc.update({ where: { id: doc.id }, data: { currentVersion: version } }),
    ]);
  } catch (e) {
    await store.delete(key).catch(() => undefined);
    if ((e as { code?: string }).code === "P2002") return { ok: false, error: "Someone else uploaded at the same moment. Reload and try again." };
    throw e;
  }
  return { ok: true, version };
}

export interface MetaInput { title: string; category: string; expiresOn: string; clientVisible: boolean }

export async function updateDoc(db: Db, ctx: Ctx, id: string, i: MetaInput): Promise<Result> {
  const doc = await docFor(db, ctx, id);
  if (!doc) return { ok: false, error: "Document not found" };
  const meta = parseUploadMeta({ category: i.category, period: doc.period ?? "", expiresOn: i.expiresOn });
  if (!meta.ok) return meta;
  const title = i.title.replace(/\s+/g, " ").trim();
  if (title.length < 2 || title.length > 150) return { ok: false, error: "The title needs 2 to 150 characters" };
  if (i.clientVisible && !canBeClientVisible(meta.category)) return { ok: false, error: "Personal papers (ID, education, previous employment, bank, background check) cannot be shown to the client" };
  await db.vaultDoc.update({ where: { id }, data: { title, category: meta.category, expiresOn: meta.expiresOn, clientVisible: i.clientVisible } });
  return { ok: true };
}

export async function binDoc(db: Db, ctx: Ctx, id: string, now = new Date()): Promise<Result> {
  const r = await db.vaultDoc.updateMany({ where: staffDocWhere(ctx, { id, deletedAt: null }), data: { deletedAt: now, deletedById: ctx.userId } });
  return r.count === 1 ? { ok: true } : { ok: false, error: "Document not found" };
}

export async function restoreDoc(db: Db, ctx: Ctx, id: string): Promise<Result> {
  const r = await db.vaultDoc.updateMany({ where: staffDocWhere(ctx, { id, deletedAt: { not: null } }), data: { deletedAt: null, deletedById: null } });
  return r.count === 1 ? { ok: true } : { ok: false, error: "Document not found in the bin" };
}

/** Removes a binned document and all its files for good. */
export async function purgeDoc(db: Db, ctx: Ctx, id: string, store: FileStore = getStore()): Promise<Result> {
  const doc = await db.vaultDoc.findFirst({ where: staffDocWhere(ctx, { id, deletedAt: { not: null } }), include: { versions: { select: { fileKey: true } } } });
  if (!doc) return { ok: false, error: "Only documents in the bin can be deleted for good" };
  for (const v of doc.versions) await store.delete(v.fileKey).catch(() => undefined);
  await db.vaultDoc.delete({ where: { id } });
  return { ok: true };
}

// ── Links and the access log ─────────────────────────────────────────────────

export async function logAccess(db: Db, a: { docId: string; versionId?: string | null; userId?: string | null; linkId?: string | null; action: "view" | "download" | "link_view" }): Promise<void> {
  await db.vaultAccess.create({ data: { docId: a.docId, versionId: a.versionId ?? null, userId: a.userId ?? null, linkId: a.linkId ?? null, action: a.action } });
}

export async function createVaultLink(db: Db, ctx: Ctx, docId: string, days: number, label: string, now = new Date()): Promise<Result<{ token: string; expiresAt: Date }>> {
  if (![1, 7, 30].includes(days)) return { ok: false, error: "Choose 1, 7 or 30 days" };
  const doc = await db.vaultDoc.findFirst({ where: staffDocWhere(ctx, { id: docId, deletedAt: null }), select: { id: true } });
  if (!doc) return { ok: false, error: "Document not found" };
  const token = newToken();
  const expiresAt = linkExpiry(now, days);
  await db.vaultLink.create({ data: { docId, tokenHash: hashToken(token), label: label.trim().slice(0, 80) || null, expiresAt, createdById: ctx.userId } });
  return { ok: true, token, expiresAt };
}

/** The file behind a link, if the link is good and the document is not in the bin. Counts and logs the open. */
export async function openVaultLink(db: Db, token: string, now = new Date()) {
  if (!token || token.length > 200) return null;
  const link = await db.vaultLink.findUnique({ where: { tokenHash: hashToken(token) }, include: { doc: { include: { versions: { orderBy: { version: "desc" }, take: 1 } } } } });
  if (!link || link.revokedAt || link.expiresAt.getTime() <= now.getTime() || link.doc.deletedAt) return null;
  const version = link.doc.versions[0];
  if (!version) return null;
  await db.vaultLink.update({ where: { id: link.id }, data: { viewCount: { increment: 1 }, lastViewedAt: now } });
  await logAccess(db, { docId: link.doc.id, versionId: version.id, linkId: link.id, action: "link_view" });
  return { version, consultancyId: link.doc.consultancyId };
}

export const vaultFile = async (fileKey: string, store: FileStore = getStore()): Promise<Buffer | null> => store.get(fileKey).catch(() => null);
