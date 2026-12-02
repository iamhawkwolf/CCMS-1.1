// Loads what the profile-sheet PDF needs (masked sheets, letterhead, logo) and renders it. Callers decide WHO may ask:
// the staff route checks the session and client scope, the portal route checks the client user, the shared link checks
// the signed token and that the candidate is in the pack. This function only ever reads the same masked sheets the pages show.
import type { Plan } from "@prisma/client";
import { db } from "@/lib/db";
import { getStore } from "@/lib/storage";
import { loadImage } from "@/lib/docs/service";
import { renderSheetsPdf } from "@/lib/sheet/sheet-pdf";
import { loadSheets } from "./share-pack";

export type ProfilesPdf = { ok: true; bytes: Uint8Array; fileName: string; count: number } | { ok: false };

export async function buildProfilesPdf(req: { id: string; consultancyId: string; clientId: string }, plan: Plan, profileIds: string[], now = new Date()): Promise<ProfilesPdf> {
  if (profileIds.length === 0) return { ok: false };
  const [full, consultancy, rows] = await Promise.all([
    db.requisition.findUnique({ where: { id: req.id }, select: { title: true, client: { select: { name: true } } } }),
    db.consultancy.findUnique({ where: { id: req.consultancyId }, select: { name: true, address: true, contactEmail: true, contactPhone: true, brandColor: true, logoKey: true, logoType: true } }),
    loadSheets(req, plan, profileIds),
  ]);
  if (!full || !consultancy || rows.length === 0) return { ok: false };
  const logo = await loadImage(getStore(), consultancy.logoKey, consultancy.logoType);
  const pdf = await renderSheetsPdf({
    sheets: rows.map((r) => r.sheet),
    requisitionTitle: full.title,
    clientName: full.client.name,
    brand: { name: consultancy.name, address: consultancy.address, contact: [consultancy.contactEmail, consultancy.contactPhone].filter(Boolean).join(" · ") || null, color: consultancy.brandColor },
    logo,
    now,
  });
  return { ok: true, bytes: pdf.bytes, fileName: pdf.fileName, count: rows.length };
}

export const pdfResponse = (r: Extract<ProfilesPdf, { ok: true }>): Response =>
  new Response(Buffer.from(r.bytes), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${r.fileName}"`, "cache-control": "private, no-store", "x-robots-tag": "noindex" } });
