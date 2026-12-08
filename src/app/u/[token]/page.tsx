import type { Metadata } from "next";
import { PausedCard } from "@/components/paused-card";
import { consultancyPaused } from "@/lib/owner/paused";
import { db } from "@/lib/db";
import { logoSrc, safeBrandColor } from "@/lib/account/logo";
import { lookupRequest } from "@/lib/hr/onboarding-service";
import { MAX_UPLOADS_PER_ITEM } from "@/lib/hr/onboarding";
import { FILE_TYPES_HELP } from "@/lib/vault/rules";
import { ActionForm } from "@/components/action-form";
import { BrandMark } from "@/components/brand-mark";
import { fmtDate } from "@/components/ui";
import { consentLine } from "@/lib/privacy/rules";
import { uploadForRequestAction } from "../actions";

export const metadata: Metadata = { title: "Your joining documents", robots: { index: false, follow: false } };

const WHY = { expired: "This link has expired.", withdrawn: "This link is no longer active.", invalid: "This link is not valid." } as const;

// Public, no sign-in. The link is the key: it is unguessable, stored hashed, and stops working on its expiry date.
// The page shows only the person's first name and which documents are still wanted, never what was uploaded.
export default async function JoinerUpload({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await lookupRequest(db, token);
  if (found.ok && (await consultancyPaused(found.consultancy.id))) return <PausedCard />;
  if (!found.ok) {
    return (
      <main className="mx-auto my-12 max-w-xl p-4">
        <div className="glass p-8 text-center">
          <h1 className="h-display">{WHY[found.reason]}</h1>
          <p className="dim mt-3">Please ask your HR contact to send you a new link.</p>
        </div>
      </main>
    );
  }
  const { request, employee, consultancy, clientName } = found;
  const accent = safeBrandColor(consultancy.brandColor);
  const left = request.items.filter((i) => i.required && !request.received.get(i.key)).length;
  return (
    <main className="mx-auto my-8 max-w-2xl p-4">
      <div className="glass p-6 sm:p-8" style={{ borderTop: accent ? `4px solid ${accent}` : undefined }}>
        <div className="mb-3 flex items-center gap-3"><BrandMark src={logoSrc(consultancy)} name={consultancy.name} size={36} /></div>
        <p className="eyebrow">{consultancy.name} for {clientName}</p>
        <h1 className="h-display mt-1">Hello {employee.firstName}, your joining documents</h1>
        <p className="dim mt-2 text-sm">Please upload clear photos or scans. Accepted: {FILE_TYPES_HELP}. This link works until {fmtDate(request.expiresAt)}. Your documents go only to your HR team.</p>
        <p className="faint mt-2 text-xs">{consentLine(consultancy.name, "employment_records")} <a className="underline" href="/privacy" target="_blank" rel="noreferrer">Privacy policy</a></p>
        {request.complete ? <p role="status" className="badge b-green mt-4" style={{ textTransform: "none" }}>Everything required has been received. Thank you! You can add more below if you need to.</p> : <p className="faint mt-4 text-sm">{left} required item{left === 1 ? "" : "s"} still to upload.</p>}
        <ul className="mt-5 grid gap-4">
          {request.items.map((i) => {
            const n = request.received.get(i.key) ?? 0;
            return (
              <li key={i.key} className="glass-flat p-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-sm">{i.label}{i.required ? "" : " (optional)"}</strong>
                  <span className={`badge ${n ? "b-green" : "b-dim"}`}>{n ? `${n} received` : "Not yet"}</span>
                </div>
                {n < MAX_UPLOADS_PER_ITEM ? (
                  <ActionForm action={uploadForRequestAction.bind(null, token, i.key)} submit={n ? "Upload another" : "Upload"} encType="multipart/form-data" resetOnOk>
                    <input className="input" type="file" name="file" required accept=".pdf,.png,.jpg,.jpeg" aria-label={`File for ${i.label}`} />
                  </ActionForm>
                ) : <p className="faint text-xs">You have uploaded the most files allowed here.</p>}
              </li>
            );
          })}
        </ul>
        <p className="faint mt-5 text-xs">Not sure about something? Contact {consultancy.name} directly. Please do not share this link with anyone.</p>
      </div>
    </main>
  );
}
