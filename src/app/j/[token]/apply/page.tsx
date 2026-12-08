import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PausedCard } from "@/components/paused-card";
import { loadPublicLink } from "@/lib/services/job-link";
import { logoSrc, safeBrandColor } from "@/lib/account/logo";
import { BrandMark } from "@/components/brand-mark";
import { Notice } from "@/components/ui";
import { CONSENT_TEXT } from "@/lib/joblink/apply";
import { ApplyForm } from "./apply-form";

export const metadata: Metadata = { title: "Apply", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function ApplyPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const pub = await loadPublicLink(token);
  if (!pub) notFound();
  if (pub.paused) return <PausedCard />;
  const { job, consultancy: c } = pub;
  const accent = safeBrandColor(c.brandColor);

  return (
    <main className="mx-auto my-8 max-w-xl p-4">
      <header className="glass mb-5 p-5" style={{ borderTop: accent ? `4px solid ${accent}` : undefined }}>
        <div className="mb-2"><BrandMark src={logoSrc(c)} name={c.name} size={34} /></div>
        <p className="eyebrow">{c.name}</p>
        <h1 className="h-display mt-1">Apply: {job.title}</h1>
      </header>
      {pub.accepting ? (
        <div className="glass p-5">
          <ApplyForm token={token} mode={process.env.BLOB_READ_WRITE_TOKEN ? "blob" : "server"} prefix={`${pub.req.consultancyId}/resumes`} consent={CONSENT_TEXT} />
        </div>
      ) : <Notice tone="blue">This role is not taking applications any more.</Notice>}
      <p className="faint mt-4 text-center text-xs"><Link href={`/j/${token}`} className="link">Back to the job</Link></p>
    </main>
  );
}
