import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireClientUser } from "@/lib/auth/context";
import { isFeatureOn } from "@/lib/features/server";
import { loadSheets } from "@/lib/services/share-pack";
import { SheetView } from "@/components/sheet-view";
import { StageBadge } from "@/components/stage";
import { Card, Empty, PageHeader } from "@/components/ui";
import { reviewProfile } from "../../actions";

export const metadata: Metadata = { title: "Candidates" };

export default async function PortalRequisition({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireClientUser();
  const { id } = await params;
  if (!(await isFeatureOn("client_portal", ctx.consultancyId, ctx.plan, ctx.clientId))) notFound();
  const req = await db.requisition.findFirst({ where: { id, clientId: ctx.clientId, consultancyId: ctx.consultancyId }, select: { id: true, title: true, clientId: true, consultancyId: true } });
  if (!req) notFound();
  // The same masked sheets as the shared link: no phone, email or original resume, and blind mode if it is on for this client.
  const [rows, watermark] = await Promise.all([loadSheets(req, ctx.plan), isFeatureOn("sheet_watermark", ctx.consultancyId, ctx.plan, ctx.clientId)]);

  return (
    <>
      <Link href="/portal" className="faint mb-2 inline-block text-sm hover:underline">← All roles</Link>
      <PageHeader eyebrow="Candidates" title={req.title} />
      {rows.length === 0 ? <Empty title="No candidates yet" hint="Your consultant will add profiles here as they find them." /> : (
        <div className="grid gap-3">
          {rows.map((r) => (
            <Card key={r.profileId}>
              <SheetView sheet={r.sheet} watermark={watermark ? ctx.consultancyName : null} stage={<StageBadge stage={r.stage} />} />
              {(r.stage === "SUBMITTED" || r.stage === "SHORTLISTED") && (
                <form action={reviewProfile.bind(null, id, r.profileId)} className="mt-4 flex flex-wrap items-center gap-2">
                  <input className="input !w-56" name="comment" placeholder="Comment (optional)" aria-label="Comment" maxLength={500} />
                  {r.stage === "SUBMITTED" && <button className="btn btn-sm btn-primary" name="to" value="SHORTLISTED" type="submit">Shortlist</button>}
                  <button className="btn btn-sm" name="to" value="INTERVIEW_SCHEDULED" type="submit">Request interview</button>
                  <button className="btn btn-sm btn-danger" name="to" value="REJECTED" type="submit">Reject</button>
                </form>
              )}
              {r.clientComment && <p className="faint mt-3 text-sm">Your note: {r.clientComment}</p>}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
