import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { PausedCard } from "@/components/paused-card";
import { loadPublicLink, recordView } from "@/lib/services/job-link";
import { ipFromForwarded } from "@/lib/auth/ratelimit";
import { logoSrc, safeBrandColor } from "@/lib/account/logo";
import { BrandMark } from "@/components/brand-mark";
import { Badge, Notice } from "@/components/ui";

// no-referrer: the address of this page is the secret, so it must not travel in a Referer header to any site a visitor goes to next.
export const metadata: Metadata = { title: "Job opening", robots: { index: false, follow: false }, referrer: "no-referrer" };

// Public, no login. It shows the role as the consultant chose to show it (lib/joblink/rules.ts builds it from an allow-list),
// with contact details hidden and the client's name withheld unless the consultant ticked to show it. Every distinct visit is counted.
export default async function JobPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const pub = await loadPublicLink(token);
  if (!pub) notFound();
  if (pub.paused) return <PausedCard />;
  const { job, consultancy: c } = pub;

  const h = await headers();
  await recordView(pub.link.id, ipFromForwarded(h.get("x-forwarded-for")) ?? ipFromForwarded(h.get("x-real-ip")), h.get("user-agent"));
  const accent = safeBrandColor(c.brandColor);

  return (
    <main className="mx-auto my-8 max-w-2xl p-4">
      <article className="glass p-6 sm:p-8" style={{ borderTop: accent ? `4px solid ${accent}` : undefined }}>
        <div className="mb-3"><BrandMark src={logoSrc(c)} name={c.name} size={36} /></div>
        <p className="eyebrow">{c.name}{job.client ? ` · ${job.client}` : ""}</p>
        <h1 className="h-display mt-1">{job.title}</h1>

        {job.facts.length > 0 && (
          <dl className="mt-5 grid gap-2 text-sm sm:grid-cols-2">
            {job.facts.map((f) => <div key={f.label} className="glass-flat px-3 py-2"><dt className="faint text-xs">{f.label}</dt><dd className="font-medium">{f.value}</dd></div>)}
          </dl>
        )}
        {job.skills.length > 0 && <div className="mt-4 flex flex-wrap gap-1.5" aria-label="Skills">{job.skills.map((k) => <Badge key={k}>{k}</Badge>)}</div>}
        {job.description && <div className="mt-6 whitespace-pre-wrap leading-relaxed">{job.description}</div>}

        <div className="mt-8">
          {pub.accepting ? (
            <>
              <Link href={`/j/${token}/apply`} className="btn btn-primary">Apply for this role</Link>
              <p className="faint mt-2 text-xs">It takes about two minutes. You will need your resume as a PDF or Word file.</p>
            </>
          ) : <Notice tone="blue">This role is not taking applications any more. Please contact {c.name} if you would like to hear about similar roles.</Notice>}
        </div>
      </article>
      <p className="faint mt-4 text-center text-xs">Shared by {c.name}. Please contact them for anything about this role.</p>
    </main>
  );
}
