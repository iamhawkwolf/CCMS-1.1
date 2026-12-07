// The monthly report as a branded PDF (T24.2), drawn with the same engine as letters and invoices: the consultancy's logo, name, address and colour.
import type { Consultancy } from "@prisma/client";
import { parseBlocks } from "@/lib/docs/blocks";
import { renderPdf } from "@/lib/docs/pdf";
import { loadImage } from "@/lib/docs/service";
import { getStore } from "@/lib/storage";
import { monthLabel, readData, reportFileName, reportText } from "./rules";

export interface ReportPdf { bytes: Uint8Array; fileName: string }

export async function reportPdf(r: { period: string; summaryNote: string | null; data: unknown; client: { name: string } }, c: Consultancy, now: Date = new Date()): Promise<ReportPdf> {
  const data = readData(r.data, r.period, r.client.name);
  const logo = await loadImage(getStore(), c.logoKey, c.logoType);
  const pdf = await renderPdf({
    title: `Monthly report: ${monthLabel(r.period)}`,
    blocks: parseBlocks(reportText(data, r.summaryNote)),
    brand: { name: c.name, address: c.address, contact: [c.contactEmail, c.contactPhone].filter(Boolean).join(" · ") || null, color: c.brandColor },
    logo,
    signature: null,
    ref: `${r.client.name} · ${r.period}`,
    createdAt: now,
  });
  return { bytes: pdf.bytes, fileName: reportFileName(r.client.name, r.period) };
}

export const reportPdfResponse = (p: ReportPdf): Response =>
  new Response(Buffer.from(p.bytes), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${p.fileName}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
