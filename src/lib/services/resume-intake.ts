// T7: bringing a resume into the app. Every route in (browser upload, bulk upload, a client's own storage, re-reading) ends in
// processResume(), so the checks and the reading are the same everywhere. The result is a ResumeUpload row: a resume that has
// been read and is waiting for a consultant to review it and submit the profile.
import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { decryptSecretStrict, encryptSecret, encryptionKey } from "@/lib/crypto/secret";
import { getStore } from "@/lib/storage";
import { checkEndpoint, getResume, listResumes, type S3Config, type S3Object } from "@/lib/storage/s3";
import { MAX_RESUME_BYTES, MIME, detectKind, extractText, type ResumeKind } from "@/lib/resume/file";
import { OCR_MAX_BYTES, looksScanned, ocrConfig, ocrPdf } from "@/lib/resume/ocr";
import { readResume } from "@/lib/resume/parse";
import { aiReaderName, readWithAi, type AiResume } from "@/lib/resume/ai-read";
import type { Ctx } from "@/lib/auth/context";

export const sha256 = (buf: Buffer): string => createHash("sha256").update(buf).digest("hex");

export type ResumeSource = "UPLOAD" | "S3";

/** Keys a browser may upload to: this consultancy's resume folder, one random id, a known extension. */
export const uploadKeyPattern = (consultancyId: string): RegExp => new RegExp(`^${consultancyId.replace(/[^\w-]/g, "")}/resumes/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(?:pdf|docx)$`);

export type ProcessResult = { ok: true; uploadId: string; name: string | null; scanned: boolean; ocr: boolean; unsure: number } | { ok: false; error: string };

interface ReadOutcome {
  extracted: Prisma.InputJsonValue;
  confidence: Prisma.InputJsonValue;
  ocr: boolean;
  scanned: boolean;
  name: string | null;
  unsure: number;
}

/** The AI reading wins where it found a value; the rule-based reading fills what it left empty. */
function fromAi(ai: AiResume, r: ReturnType<typeof readResume>, scanned: boolean): ReadOutcome {
  const f = r.fields;
  const employers = (ai.employers.length ? ai.employers : r.employers).filter((e) => !ai.currentCompany || e.toLowerCase() !== ai.currentCompany.toLowerCase());
  return {
    extracted: {
      name: ai.name ?? f.name, email: ai.email ?? f.email, phone: ai.phone ?? f.phone, location: ai.location ?? r.location,
      currentCompany: ai.currentCompany ?? f.currentCompany, experienceYears: ai.experienceYears ?? f.experienceYears,
      currentCtc: ai.currentCtc ?? f.currentCtc, expectedCtc: ai.expectedCtc ?? f.expectedCtc, noticeDays: ai.noticeDays ?? f.noticeDays,
      currentTitle: ai.currentTitle, summary: ai.summary, experience: ai.experience, certifications: ai.certifications, languages: r.languages,
      skills: ai.skills.length ? ai.skills : r.skills, education: ai.education.length ? ai.education : r.education, employers,
    },
    confidence: { unsure: [], scanned: false, ocrNote: null, readerVersion: r.readerVersion, reader: "ai", hadText: true },
    ocr: scanned,
    scanned: false,
    name: ai.name ?? f.name,
    unsure: 0,
  };
}

/** Text from the file (by OCR if it is a scan and OCR is on), then the reader. Never throws on an unreadable file. */
export async function readFile(buf: Buffer, kind: ResumeKind, allowOcr: boolean, ocrFetch?: typeof fetch): Promise<ReadOutcome> {
  let text = "";
  try {
    text = await extractText(buf, kind);
  } catch {
    /* unreadable: treated like a scan */
  }
  let ocr = false;
  let ocrNote: string | null = null;
  const scanned = kind === "pdf" && looksScanned(text);
  if (scanned && allowOcr) {
    const cfg = ocrConfig();
    if (cfg) {
      const res = await ocrPdf(buf, cfg, ocrFetch);
      if (res.ok) {
        text = res.text;
        ocr = true;
      } else ocrNote = res.error;
    }
  }
  const r = readResume(text);
  // The whole-resume reader (Claude) goes first when it is switched on: it sees every page and fills what the rules cannot (location, title, history).
  if (allowOcr && aiReaderName()) {
    const input = kind === "pdf" && buf.length <= OCR_MAX_BYTES ? { pdf: buf } : text.trim() ? { text } : null;
    const ai = input ? await readWithAi(input, process.env, ocrFetch) : null;
    if (ai?.ok) return fromAi(ai.resume, r, scanned);
    if (ai) ocrNote = ocrNote ?? ai.error;
  }
  return {
    extracted: { ...r.fields, location: r.location, currentTitle: r.currentTitle, summary: r.summary, experience: r.experience, certifications: r.certifications, languages: r.languages, skills: r.skills, education: r.education, employers: r.employers },
    confidence: { unsure: r.unsure, scanned: scanned && !ocr, ocrNote, readerVersion: r.readerVersion, hadText: !looksScanned(text) },
    ocr,
    scanned: scanned && !ocr,
    name: r.fields.name,
    unsure: r.unsure.length,
  };
}

/**
 * A resume that is already stored (browser upload) or just fetched (client storage). Checks the file by its first bytes, reads it
 * and queues it for review. A file that is not a PDF or Word document is deleted again.
 */
export async function processResume(ctx: Pick<Ctx, "consultancyId" | "userId">, requisitionId: string | null, f: { key: string; fileName: string; buf: Buffer; source: ResumeSource; sourceRef?: string | null }, ocrFetch?: typeof fetch): Promise<ProcessResult> {
  const reject = async (error: string): Promise<ProcessResult> => {
    await getStore().delete(f.key).catch(() => undefined);
    return { ok: false, error };
  };
  if (f.buf.length === 0) return reject("The file is empty.");
  if (f.buf.length > MAX_RESUME_BYTES) return reject(`The file is over ${Math.round(MAX_RESUME_BYTES / 1048576)} MB.`);
  const kind = detectKind(f.buf);
  if (!kind) return reject("Only PDF and Word (.docx) resumes are accepted.");
  // Resumes from a client's own storage are never sent to a third party for reading, whatever is switched on.
  const read = await readFile(f.buf, kind, f.source === "UPLOAD", ocrFetch);
  const up = await db.resumeUpload.create({
    data: { consultancyId: ctx.consultancyId, requisitionId, key: f.key, fileName: f.fileName.slice(0, 120), size: f.buf.length, extracted: read.extracted, confidence: read.confidence, kind, ocr: read.ocr, source: f.source, sourceRef: f.sourceRef ?? null, sha256: sha256(f.buf), createdById: ctx.userId },
  });
  await audit(ctx.consultancyId, ctx.userId, "resume.upload", "ResumeUpload", up.id, { source: f.source, ocr: read.ocr });
  return { ok: true, uploadId: up.id, name: read.name, scanned: read.scanned, ocr: read.ocr, unsure: read.unsure };
}

/** A file the browser put in storage directly (see /api/resume/upload): fetch it back by key and process it. A null requisition means it came from the Candidates tab. */
export async function registerUploaded(ctx: Pick<Ctx, "consultancyId" | "userId">, requisitionId: string | null, key: string, fileName: string): Promise<ProcessResult> {
  if (!uploadKeyPattern(ctx.consultancyId).test(key)) return { ok: false, error: "That file was not uploaded the usual way." };
  if (await db.resumeUpload.findFirst({ where: { consultancyId: ctx.consultancyId, key }, select: { id: true } })) return { ok: false, error: "That file was already read." };
  const buf = await getStore().get(key);
  if (!buf) return { ok: false, error: "The uploaded file could not be found. Try again." };
  return processResume(ctx, requisitionId, { key, fileName, buf, source: "UPLOAD" });
}

/** Read the stored file again with today's reader (and OCR, if it was uploaded and OCR is on). */
export async function rereadUpload(ctx: Pick<Ctx, "consultancyId" | "userId">, uploadId: string, ocrFetch?: typeof fetch): Promise<{ ok: true } | { ok: false; error: string }> {
  const up = await db.resumeUpload.findFirst({ where: { id: uploadId, consultancyId: ctx.consultancyId } });
  if (!up) return { ok: false, error: "That resume was not found." };
  const buf = await getStore().get(up.key);
  const kind = buf ? detectKind(buf) : null;
  if (!buf || !kind) return { ok: false, error: "The stored file could not be read." };
  if (up.sha256 && sha256(buf) !== up.sha256) return { ok: false, error: "The stored file does not match what was uploaded, so it was not read. Upload it again." };
  const read = await readFile(buf, kind, up.source === "UPLOAD", ocrFetch);
  await db.resumeUpload.update({ where: { id: up.id }, data: { extracted: read.extracted, confidence: read.confidence, ocr: read.ocr, kind, rereadAt: new Date() } });
  return { ok: true };
}

// ---- A client's own storage (T7.4) -----------------------------------------------------------------------------

type ConnRow = { id: string; consultancyId: string; endpoint: string; region: string; bucket: string; prefix: string; accessKeyEnc: string; secretKeyEnc: string };

export function s3Config(c: ConnRow): S3Config {
  return { endpoint: c.endpoint, region: c.region, bucket: c.bucket, prefix: c.prefix, accessKey: decryptSecretStrict(c.accessKeyEnc), secretKey: decryptSecretStrict(c.secretKeyEnc) };
}

export interface ConnectionInput { name: string; endpoint: string; region: string; bucket: string; prefix: string; accessKey: string; secretKey: string; clientId: string | null }

/** Validate, test the keys with a real listing, then save them encrypted. Nothing is saved if the check fails. */
export async function saveConnection(ctx: Pick<Ctx, "consultancyId" | "userId">, i: ConnectionInput, fetchImpl?: typeof fetch): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  try {
    encryptionKey(); // fail early, before any network call, if there is nowhere safe to keep the keys
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "ENCRYPTION_KEY is not set." };
  }
  const ep = checkEndpoint(i.endpoint);
  if (!ep.ok) return ep;
  if (!i.name.trim() || !i.bucket.trim() || !i.accessKey.trim() || !i.secretKey.trim()) return { ok: false, error: "Fill in the name, bucket, access key and secret key." };
  if (!/^[a-z0-9][a-z0-9.\-_]{1,62}$/i.test(i.bucket.trim())) return { ok: false, error: "The bucket name has characters a bucket cannot have." };
  const prefix = i.prefix.trim().replace(/^\/+/, "");
  const cfg: S3Config = { endpoint: ep.url.origin, region: i.region.trim() || "us-east-1", bucket: i.bucket.trim(), prefix, accessKey: i.accessKey.trim(), secretKey: i.secretKey.trim() };
  try {
    await listResumes(cfg, { limit: 1, fetchImpl });
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not reach the storage." };
  }
  const row = await db.storageConnection.create({
    data: { consultancyId: ctx.consultancyId, clientId: i.clientId, name: i.name.trim().slice(0, 80), endpoint: cfg.endpoint, region: cfg.region, bucket: cfg.bucket, prefix, accessKeyEnc: encryptSecret(cfg.accessKey), secretKeyEnc: encryptSecret(cfg.secretKey), createdById: ctx.userId, lastCheckedAt: new Date() },
  });
  await audit(ctx.consultancyId, ctx.userId, "storage.connect", "StorageConnection", row.id, { bucket: cfg.bucket, endpoint: cfg.endpoint });
  return { ok: true, id: row.id };
}

/** Files in the connection's folder that have not already been imported. */
export async function listNewFiles(consultancyId: string, conn: ConnRow, fetchImpl?: typeof fetch): Promise<S3Object[]> {
  const all = await listResumes(s3Config(conn), { limit: 100, fetchImpl });
  if (all.length === 0) return [];
  const done = await db.resumeUpload.findMany({ where: { consultancyId, sourceRef: { in: all.map((o) => `${conn.id}:${o.key}`) } }, select: { sourceRef: true } });
  const have = new Set(done.map((d) => d.sourceRef));
  return all.filter((o) => !have.has(`${conn.id}:${o.key}`));
}

/** Fetch each chosen file from the client's bucket into our storage and queue it for review. Up to 10 at a time. */
export async function importFromStorage(ctx: Pick<Ctx, "consultancyId" | "userId">, requisitionId: string, conn: ConnRow, keys: string[], fetchImpl?: typeof fetch): Promise<Array<{ key: string; result: ProcessResult }>> {
  const cfg = s3Config(conn);
  const out: Array<{ key: string; result: ProcessResult }> = [];
  for (const key of keys.slice(0, 10)) {
    const ref = `${conn.id}:${key}`;
    if (!key.startsWith(cfg.prefix)) {
      out.push({ key, result: { ok: false, error: "That file is outside the connected folder." } });
      continue;
    }
    if (await db.resumeUpload.findFirst({ where: { consultancyId: ctx.consultancyId, sourceRef: ref }, select: { id: true } })) {
      out.push({ key, result: { ok: false, error: "Already imported." } });
      continue;
    }
    let buf: Buffer;
    try {
      buf = await getResume(cfg, key, MAX_RESUME_BYTES, { fetchImpl });
    } catch (e) {
      out.push({ key, result: { ok: false, error: e instanceof Error ? e.message : "Could not download it." } });
      continue;
    }
    const kind = detectKind(buf);
    if (!kind) {
      out.push({ key, result: { ok: false, error: "Not a PDF or Word file." } });
      continue;
    }
    const stored = `${ctx.consultancyId}/resumes/${crypto.randomUUID()}.${kind}`;
    await getStore().put(stored, buf, MIME[kind]);
    out.push({ key, result: await processResume(ctx, requisitionId, { key: stored, fileName: key.split("/").pop() ?? key, buf, source: "S3", sourceRef: ref }) });
  }
  return out;
}

// ---- Deleting files on request (T7.8) ---------------------------------------------------------------------------

/** Remove the original resume files of a candidate (every profile's file) and say when. The candidate's details stay. */
export async function eraseCandidateFiles(ctx: Pick<Ctx, "consultancyId" | "userId">, candidateId: string): Promise<{ ok: true; deleted: number } | { ok: false; error: string }> {
  const c = await db.candidate.findFirst({ where: { id: candidateId, consultancyId: ctx.consultancyId }, select: { id: true, resumeKey: true } });
  if (!c) return { ok: false, error: "Candidate not found." };
  const profiles = await db.profile.findMany({ where: { candidateId, requisition: { consultancyId: ctx.consultancyId }, resumeKey: { not: null } }, select: { id: true, resumeKey: true } });
  const store = getStore();
  const failed: string[] = [];
  // A file can be held by the candidate record and by a profile submitted from it: delete each stored file once.
  const gone = new Set<string>();
  const remove = async (key: string): Promise<boolean> => {
    if (gone.has(key)) return true;
    try {
      await store.delete(key);
      gone.add(key);
      return true;
    } catch {
      return false;
    }
  };
  for (const p of profiles) if (!(await remove(p.resumeKey!))) failed.push(p.id);
  const ok = profiles.filter((p) => !failed.includes(p.id)).map((p) => p.id);
  await db.profile.updateMany({ where: { id: { in: ok } }, data: { resumeKey: null, resumeName: null } });
  let own = 0;
  if (c.resumeKey) {
    if (await remove(c.resumeKey)) {
      await db.candidate.update({ where: { id: candidateId }, data: { resumeKey: null, resumeName: null, resumeSha256: null } });
      own = 1;
    } else failed.push(candidateId);
  }
  if (failed.length === 0) await db.candidate.update({ where: { id: candidateId }, data: { filesDeletedAt: new Date() } });
  await audit(ctx.consultancyId, ctx.userId, "candidate.files_deleted", "Candidate", candidateId, { files: ok.length + own, failed: failed.length });
  return failed.length ? { ok: false, error: `${failed.length} file(s) could not be deleted. Nothing else was changed for them; try again.` } : { ok: true, deleted: ok.length + own };
}
