import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { PausedCard } from "@/components/paused-card";
import { consultancyPaused } from "@/lib/owner/paused";
import { logoSrc, safeBrandColor } from "@/lib/account/logo";
import { loadByToken } from "@/lib/reports/service";
import { monthLabel, readData } from "@/lib/reports/rules";
import { ReportBody } from "@/components/report-body";
import { BrandMark } from "@/components/brand-mark";

export const metadata: Metadata = { title: "Monthly report", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

// The client's own page for one monthly report: read it and download the PDF. Reached only by the secret link sent to them.
export default async function PublicReport({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = await loadByToken(db, token);
  if (!r) notFound();
  if (await consultancyPaused(r.consultancyId)) return <PausedCard />;
  const c = r.client.consultancy;
  const accent = safeBrandColor(c.brandColor);
  return (
    <main className="mx-auto my-8 max-w-3xl p-4">
      <article className="glass p-8" style={{ borderTop: accent ? `4px solid ${accent}` : undefined }}>
        <div className="mb-4 flex items-center gap-3"><BrandMark src={logoSrc(c)} name={c.name} size={36} /><div><p className="eyebrow">{c.name}</p><h1 className="h-display">{monthLabel(r.period)}</h1></div></div>
        <p className="dim mb-4 text-sm">Monthly report for {r.client.name}</p>
        <a className="btn btn-primary" href={`/r/${token}/pdf`} target="_blank" rel="noreferrer">Download the report (PDF)</a>
        <div className="mt-6"><ReportBody data={readData(r.data, r.period, r.client.name)} note={r.summaryNote} /></div>
      </article>
    </main>
  );
}
