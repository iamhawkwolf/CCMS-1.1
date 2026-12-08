import type { Metadata } from "next";
import { PausedCard } from "@/components/paused-card";
import { consultancyPaused } from "@/lib/owner/paused";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { isFeatureOn } from "@/lib/features/server";
import { logoSrc, safeBrandColor } from "@/lib/account/logo";
import { allowedNextStages } from "@/lib/requisition/stages";
import { CLIENT_STAGES, loadPackForToken, loadSheets, recordPackView } from "@/lib/services/share-pack";
import { BrandMark } from "@/components/brand-mark";
import { SheetView } from "@/components/sheet-view";
import { StageBadge } from "@/components/stage";
import { Empty, ErrorLine, Notice } from "@/components/ui";
import { REJECTION_REASONS } from "@/lib/requisition/review";
import { packReview } from "./actions";

export const metadata: Metadata = { title: "Candidate profiles", robots: { index: false, follow: false }, referrer: "no-referrer" };

// Public, tracked, and limited: candidates' sheets for one requisition, with no contact details and no original resumes.
// The address carries a signed token; a changed, expired or withdrawn link is simply "not found".
export default async function SharedPack({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ c?: string; done?: string; error?: string }> }) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  const loaded = await loadPackForToken(token);
  if (!loaded) notFound();
  const { pack, consultancy } = loaded;
  if (await consultancyPaused(consultancy.id)) return <PausedCard />;
  const req = pack.requisition;

  const inPack = new Set(pack.items.map((i) => i.profileId));
  const focus = sp.c && inPack.has(sp.c) ? sp.c : null;
  const h = await headers();
  await recordPackView(pack.id, focus, h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null, h.get("user-agent"));

  const [rows, watermarkOn] = await Promise.all([loadSheets({ id: req.id, consultancyId: req.consultancyId, clientId: req.clientId }, consultancy.plan, [...inPack]), isFeatureOn("sheet_watermark", req.consultancyId, consultancy.plan, req.clientId)]);
  const accent = safeBrandColor(consultancy.brandColor);
  const stamp = watermarkOn ? consultancy.name : null;
  const base = `/p/${encodeURIComponent(token)}`;
  const one = focus ? rows.find((r) => r.profileId === focus) : null;

  return (
    <main className="mx-auto my-8 max-w-3xl p-4">
      <header className="glass mb-5 p-5" style={{ borderTop: accent ? `4px solid ${accent}` : undefined }}>
        <div className="mb-2"><BrandMark src={logoSrc(consultancy)} name={consultancy.name} size={34} /></div>
        <p className="eyebrow">{consultancy.name} · {req.client.name}</p>
        <h1 className="h-display mt-1">{req.title}</h1>
        {pack.note && <p className="dim mt-3 whitespace-pre-line text-sm">{pack.note}</p>}
        {pack.expiresAt && <p className="faint mt-2 text-xs">This link is open until {pack.expiresAt.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}.</p>}
      </header>

      {sp.error && <div className="mb-4"><ErrorLine>{sp.error}</ErrorLine></div>}
      {sp.done && <div className="mb-4"><Notice tone="green">Thank you. Your answer has been sent to {consultancy.name}.</Notice></div>}

      {one ? (
        <>
          <Link href={base} className="faint mb-3 inline-block text-sm hover:underline">← All candidates in this pack</Link>
          <SheetView sheet={one.sheet} watermark={stamp} stage={<StageBadge stage={one.stage} />} />
          <a href={`${base}/pdf?c=${encodeURIComponent(one.profileId)}`} className="btn mt-3 inline-block" download>Download this profile (PDF)</a>
          {one.clientComment && <p className="dim mt-3 text-sm">Your note: {one.clientComment}</p>}
          {allowedNextStages(one.stage).some((s) => (CLIENT_STAGES as readonly string[]).includes(s)) && (
            <form action={packReview.bind(null, token, one.profileId)} className="glass mt-4 grid gap-3 p-4">
              <label className="field"><span>Your name (optional)</span><input className="input" name="who" maxLength={60} autoComplete="name" /></label>
              <label className="field"><span>Comment (optional)</span><input className="input" name="comment" maxLength={500} /></label>
              <label className="field"><span>If rejecting: the reason</span><select className="input" name="reason" defaultValue=""><option value="">Choose a reason</option>{REJECTION_REASONS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</select></label>
              <div className="flex flex-wrap gap-2">
                {allowedNextStages(one.stage).includes("SHORTLISTED") && <button className="btn btn-primary" name="to" value="SHORTLISTED" type="submit">Shortlist</button>}
                {allowedNextStages(one.stage).includes("INTERVIEW_SCHEDULED") && <button className="btn" name="to" value="INTERVIEW_SCHEDULED" type="submit">Request interview</button>}
                {allowedNextStages(one.stage).includes("REJECTED") && <button className="btn btn-danger" name="to" value="REJECTED" type="submit">Reject</button>}
              </div>
            </form>
          )}
        </>
      ) : rows.length === 0 ? (
        <Empty title="Nothing to show" hint="These candidates are no longer available." />
      ) : (
        <>
        <a href={`${base}/pdf`} className="btn mb-3 inline-block" download>Download all profiles (PDF)</a>
        <ul className="grid gap-3">
          {rows.map((r) => (
            <li key={r.profileId}>
              <Link href={`${base}?c=${encodeURIComponent(r.profileId)}`} className="glass-flat flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:underline">
                <span className="min-w-0"><span className="block font-semibold">{r.sheet.name}</span><span className="faint block truncate text-xs">{r.sheet.facts.map((f) => f.value).slice(0, 3).join(" · ")}</span></span>
                <StageBadge stage={r.stage} />
              </Link>
            </li>
          ))}
        </ul>
        </>
      )}
      <p className="faint mt-6 text-center text-xs">Shared by {consultancy.name}. Contact details are held back; please ask {consultancy.name} to arrange any conversation with a candidate.</p>
    </main>
  );
}
