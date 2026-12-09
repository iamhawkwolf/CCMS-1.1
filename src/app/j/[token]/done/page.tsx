import type { Metadata } from "next";
import { PausedCard } from "@/components/paused-card";
import { notFound } from "next/navigation";
import { loadPublicLink } from "@/lib/services/job-link";
import { logoSrc, safeBrandColor } from "@/lib/account/logo";
import { BrandMark } from "@/components/brand-mark";

export const metadata: Metadata = { title: "Application received", robots: { index: false, follow: false }, referrer: "no-referrer" };

// The confirmation. It says nothing about who else applied, and the same page is shown for a first application and a repeat one.
export default async function DonePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const pub = await loadPublicLink(token);
  if (!pub) notFound();
  if (pub.paused) return <PausedCard />;
  const c = pub.consultancy;
  const accent = safeBrandColor(c.brandColor);
  return (
    <main className="mx-auto my-8 max-w-xl p-4">
      <section className="glass p-6 text-center" style={{ borderTop: accent ? `4px solid ${accent}` : undefined }}>
        <div className="mb-3 flex justify-center"><BrandMark src={logoSrc(c)} name={c.name} size={36} /></div>
        <p className="eyebrow">{c.name}</p>
        <h1 className="h-display mt-1">Thank you, we have your application</h1>
        <p className="dim mt-3">for <strong>{pub.job.title}</strong>.</p>
        <p className="dim mt-4 text-sm">{c.name} will read your resume and contact you if your profile fits. Your details are kept private and are shared with the employer only after they have spoken to you. You can ask {c.name} to delete them at any time.</p>
        <p className="faint mt-4 text-xs">You can close this page.</p>
      </section>
    </main>
  );
}
