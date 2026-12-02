import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireCan } from "@/lib/auth/context";
import { isFeatureOn } from "@/lib/features/server";
import { loadRequisitionFor } from "@/lib/services/requisition-admin";
import { loadSheets, PACK_MAX_PROFILES } from "@/lib/services/share-pack";
import { SheetView } from "@/components/sheet-view";
import { PendingButton } from "@/components/loading";
import { StageBadge } from "@/components/stage";
import { Card, ErrorLine, Field, Notice, PageHeader } from "@/components/ui";
import { sharePack } from "../../share-actions";

export const metadata: Metadata = { title: "Share profiles" };

// The review step: the consultant sees each sheet exactly as the client will, fixes the wording, and only then sends.
export default async function ShareReview({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ p?: string | string[]; error?: string }> }) {
  const ctx = await requireCan("requisitions.manage");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const req = await loadRequisitionFor(ctx, id);
  if (!req) notFound();
  const ids = [...new Set((Array.isArray(sp.p) ? sp.p : sp.p ? [sp.p] : []).map(String))].slice(0, PACK_MAX_PROFILES);
  const [rows, raw, contacts, blind] = await Promise.all([
    loadSheets(req, ctx.plan, ids),
    db.profile.findMany({ where: { id: { in: ids }, requisitionId: id }, select: { id: true, pitch: true, reasonForChange: true } }),
    db.clientContact.findMany({ where: { clientId: req.clientId }, orderBy: [{ isPrimary: "desc" }, { name: "asc" }] }),
    isFeatureOn("blind_mode", ctx.consultancyId, ctx.plan, req.clientId),
  ]);
  const shareable = rows.filter((r) => r.stage !== "REJECTED");
  const rawOf = new Map(raw.map((r) => [r.id, r]));

  return (
    <>
      <PageHeader eyebrow={req.title} title="Review before sharing" back={`/app/requisitions/${id}`} />
      {sp.error && <ErrorLine>{sp.error}</ErrorLine>}
      {shareable.length === 0 ? <Notice>Pick candidates on the requisition first. Rejected candidates cannot be shared.</Notice> : (
        <form action={sharePack.bind(null, id)} className="grid max-w-3xl gap-5">
          {shareable.map((r) => <input key={r.profileId} type="hidden" name="p" value={r.profileId} />)}
          <Notice tone="blue">This is exactly what the client will see. Phone numbers, emails, links and addresses are never shown, and the original resume is never reachable. {blind ? "This client is on blind mode: names are initials and employers are hidden." : ""} The text below is cleaned of contact details when you send it.</Notice>
          {shareable.map((r) => (
            <Card key={r.profileId}>
              <SheetView sheet={r.sheet} stage={<StageBadge stage={r.stage} />} />
              <a href={`/app/requisitions/${id}/pdf?c=${encodeURIComponent(r.profileId)}`} className="btn mt-3 inline-block" download>Preview branded PDF</a>
              <div className="mt-3 grid gap-3">
                <Field label="Your pitch to the client" hint="Why this candidate fits. Do not put contact details here."><textarea className="input" name={`pitch_${r.profileId}`} rows={3} maxLength={1500} defaultValue={rawOf.get(r.profileId)?.pitch ?? ""} /></Field>
                <Field label="Reason for change"><input className="input" name={`reason_${r.profileId}`} maxLength={500} defaultValue={rawOf.get(r.profileId)?.reasonForChange ?? ""} /></Field>
              </div>
            </Card>
          ))}
          <Card className="grid gap-4">
            <h2 className="h-section">Send it</h2>
            <Field label="Message to the client (optional)"><textarea className="input" name="note" rows={2} maxLength={500} /></Field>
            <Field label="Link stays open for"><select className="input !w-56" name="days" defaultValue="14"><option value="7">7 days</option><option value="14">14 days</option><option value="30">30 days</option><option value="90">90 days</option></select></Field>
            <fieldset className="grid gap-2">
              <legend className="faint mb-1 text-xs">Send the link to</legend>
              {contacts.length === 0 && <p className="faint text-sm">This client has no contacts yet. You can still copy the link afterwards.</p>}
              {contacts.map((c) => (
                <div key={c.id} className="flex flex-wrap items-center gap-4 text-sm">
                  <span className="min-w-40 font-medium">{c.name}</span>
                  <label className="flex items-center gap-1.5"><input type="checkbox" name={`email_${c.id}`} value="yes" disabled={!c.email} /> Email {c.email ?? <span className="faint">(none)</span>}</label>
                  <label className="flex items-center gap-1.5"><input type="checkbox" name={`wa_${c.id}`} value="yes" disabled={!c.phone} /> WhatsApp {c.phone ?? <span className="faint">(none)</span>}</label>
                </div>
              ))}
            </fieldset>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="reviewed" value="yes" className="mt-1" required /> I have checked each sheet above.</label>
            <div><PendingButton className="btn btn-primary" pendingText="Sending..." overlay="Creating the pack">Create the pack{contacts.length ? " and send" : ""}</PendingButton></div>
          </Card>
        </form>
      )}
    </>
  );
}
