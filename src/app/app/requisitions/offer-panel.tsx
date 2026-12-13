import type { Offer } from "@prisma/client";
import { RememberForm } from "@/components/remember-form";
import { Badge, Field, fmtDate } from "@/components/ui";
import { JOINING_LABEL, STATUS_LABEL, breakupText, isEditable, isLive } from "@/lib/offer/rules";
import { componentsOf } from "@/lib/services/offer";
import { ConfirmButton } from "@/components/confirm-button";
import { sendDirectAction, confirmJoiningAction, recordAcceptanceAction, createOfferAction, didNotJoinAction, earlyExitAction, joinedAction, placementInvoiceAction, letterAction, sendOfferAction, submitApprovalAction, updateOfferAction, withdrawOfferAction } from "../offers/actions";

const inr = (n: number): string => `₹${n.toLocaleString("en-IN")}`;
const iso = (d: Date | null): string => (d ? d.toISOString().slice(0, 10) : "");
const tone = (s: Offer["status"]) => (s === "ACCEPTED" ? "green" : s === "DECLINED" || s === "LAPSED" || s === "WITHDRAWN" ? "dim" : "blue") as "green" | "dim" | "blue";

function OfferFields({ o, guarantee = 90 }: { o?: Offer; guarantee?: number }) {
  return (
    <>
      <Field label="Designation"><input className="input" name="designation" required defaultValue={o?.designation} /></Field>
      <Field label="Annual CTC (₹)"><input className="input" name="ctc" type="number" min={1000} required defaultValue={o?.ctc} /></Field>
      <Field label="Date of joining"><input className="input" name="joiningDate" type="date" required defaultValue={iso(o?.joiningDate ?? null)} /></Field>
      <Field label="Offer open until" hint="The last day the candidate can answer."><input className="input" name="validUntil" type="date" required defaultValue={iso(o?.validUntil ?? null)} /></Field>
      <Field label="Department"><input className="input" name="department" defaultValue={o?.department ?? ""} /></Field>
      <Field label="Work location"><input className="input" name="location" defaultValue={o?.location ?? ""} /></Field>
      <Field label="Reports to"><input className="input" name="reportingTo" defaultValue={o?.reportingTo ?? ""} /></Field>
      <Field label="Probation (months)"><input className="input" name="probationMonths" type="number" min={0} max={24} defaultValue={o?.probationMonths ?? ""} /></Field>
      <Field label="Notice period (days)"><input className="input" name="noticeDays" type="number" min={0} max={365} defaultValue={o?.noticeDays ?? ""} /></Field>
      <Field label="Replacement guarantee (days)" hint="If they leave within this, the client gets a free replacement."><input className="input" name="guaranteeDays" type="number" min={0} max={365} defaultValue={o?.guaranteeDays ?? guarantee} /></Field>
      <div className="sm:col-span-2"><Field label="Candidate's address (for the letter)"><textarea className="input" name="candidateAddress" rows={2} maxLength={400} defaultValue={o?.candidateAddress ?? ""} /></Field></div>
      <div className="sm:col-span-2"><Field label="CTC breakup" hint="One part per line: Name: amount a year. They must add up to the CTC. Leave empty for a standard split (basic 40%, house rent half of basic, special allowance for the rest)."><textarea className="input" name="breakup" rows={4} defaultValue={o ? breakupText(componentsOf(o)) : ""} /></Field></div>
    </>
  );
}

/** One candidate's offers: drafting, the letter, the client's approval, sending, the answer, joining and the guarantee. */
export function OfferPanel({ requisitionId, profileId, stage, offers, templates, canManage, candidateLink, defaultGuarantee }: { requisitionId: string; profileId: string; stage: string; offers: Offer[]; templates: Array<{ id: string; name: string }>; canManage: boolean; candidateLink: (id: string) => string | null; defaultGuarantee: number }) {
  const live = offers.some((o) => isLive(o.status));
  const canStart = canManage && !live && (stage === "INTERVIEW_SCHEDULED" || stage === "OFFERED");
  if (offers.length === 0 && !canStart) return null;
  return (
    <details className="mt-2">
      <summary className="cursor-pointer text-xs font-medium">Offer ({offers.length})</summary>
      <div className="mt-2 grid gap-3">
        {offers.map((o) => {
          const parts = componentsOf(o);
          const link = o.status === "SENT" ? candidateLink(o.id) : null;
          return (
            <div key={o.id} className="rounded-lg border p-3 text-sm" style={{ borderColor: "var(--line)" }}>
              <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{o.designation}: {inr(o.ctc)} a year</span><Badge tone={tone(o.status)}>{STATUS_LABEL[o.status]}</Badge></div>
              <p className="dim text-xs">Joining {fmtDate(o.joiningDate)} · open until {fmtDate(o.validUntil)}{o.location ? ` · ${o.location}` : ""} · {o.guaranteeDays}-day guarantee</p>
              <p className="faint text-xs">{parts.map((p) => `${p.name} ${inr(p.annual)}`).join(" · ")}</p>
              {o.approvalNote && <p className="dim mt-1 text-xs">Client: {o.approvalNote}</p>}
              {o.counterNote && <p className="mt-1 text-xs"><Badge tone="blue">Candidate note</Badge> {o.counterNote}</p>}
              {o.declineReason && <p className="dim mt-1 text-xs">Declined: {o.declineReason}</p>}
              {link && <code className="dim mt-1 block break-all text-xs">{link}</code>}
              {o.docId && <p className="mt-1 text-xs"><a className="link" href={`/api/documents/${o.docId}`} target="_blank" rel="noopener noreferrer">Open the offer letter (PDF)</a></p>}

              {canManage && isEditable(o.status) && (
                <>
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs font-medium">Edit the offer</summary>
                    <RememberForm id={`offer-edit-${o.id}`} action={updateOfferAction.bind(null, requisitionId, o.id)} className="mt-2 grid gap-3 sm:grid-cols-2"><OfferFields o={o} /><div className="sm:col-span-2"><button className="btn btn-sm btn-primary" type="submit">Save</button></div></RememberForm>
                  </details>
                  <form action={letterAction.bind(null, requisitionId, o.id)} className="mt-2 flex flex-wrap items-end gap-2">
                    <Field label="Offer letter template"><select className="input !w-60" name="templateId" required defaultValue={templates[0]?.id ?? ""}>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
                    <button className="btn btn-sm" type="submit" disabled={templates.length === 0}>{o.docId ? "Make the letter again" : "Make the letter"}</button>
                    {templates.length === 0 && <span className="faint text-xs"><a className="accent underline" href="/app/templates">Add the starter letter templates</a> first (one click), then come back.</span>}
                  </form>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <form action={sendDirectAction.bind(null, requisitionId, o.id)}><ConfirmButton className="btn btn-sm btn-primary" disabled={!o.docId} confirm="Send this offer to the candidate now?" pendingText="Sending...">Send the offer to the candidate now</ConfirmButton></form>
                    <form action={submitApprovalAction.bind(null, requisitionId, o.id)}><button className="btn btn-sm" type="submit" disabled={!o.docId}>Ask the client to approve the letter first</button></form>
                    {!o.docId ? <span className="faint text-xs">Make the letter first.</span> : <span className="faint text-xs">Use "now" when the client has already chosen this person.</span>}
                  </div>
                </>
              )}
              {canManage && o.status === "SENT" && (
                <form action={recordAcceptanceAction.bind(null, requisitionId, o.id)} className="mt-2 flex flex-wrap items-end gap-2">
                  <Field label="Candidate said yes by"><select className="input !w-40" name="via" defaultValue="phone"><option value="phone">Phone call</option><option value="WhatsApp">WhatsApp</option><option value="email">Email</option><option value="in person">In person</option></select></Field>
                  <button className="btn btn-sm" type="submit">Mark the offer as accepted</button>
                  <span className="faint text-xs">Use this when they did not use the link we sent.</span>
                </form>
              )}
              {canManage && o.status === "APPROVED" && <form action={sendOfferAction.bind(null, requisitionId, o.id)} className="mt-2"><button className="btn btn-sm btn-primary" type="submit">Send the offer to the candidate</button></form>}
              {canManage && (o.status === "DRAFT" || o.status === "PENDING_APPROVAL" || o.status === "CHANGES_REQUESTED" || o.status === "APPROVED" || o.status === "SENT" || (o.status === "ACCEPTED" && o.joining !== "JOINED")) && (
                <form action={withdrawOfferAction.bind(null, requisitionId, o.id)} className="mt-2"><button className="btn btn-sm btn-danger" type="submit">Withdraw the offer</button></form>
              )}

              {o.status === "ACCEPTED" && (
                <div className="mt-3 grid gap-2 border-t pt-2" style={{ borderColor: "var(--line)" }}>
                  <div className="flex items-center gap-2"><span className="font-medium">Joining</span><Badge tone={o.joining === "JOINED" ? "green" : "blue"}>{JOINING_LABEL[o.joining]}</Badge></div>
                  {o.joining === "JOINED" && o.joinedOn && <p className="dim text-xs">Joined {fmtDate(o.joinedOn)}. Guarantee until {fmtDate(o.guaranteeEndsOn)}.</p>}
                  {o.joining === "DID_NOT_JOIN" && <p className="dim text-xs">Did not join: {o.didNotJoinReason}</p>}
                  {o.earlyExitOn && <p className="text-xs"><Badge tone="red">Left</Badge> {fmtDate(o.earlyExitOn)}: {o.earlyExitReason}. {o.replacementRequisitionId ? <a className="link" href={`/app/requisitions/${o.replacementRequisitionId}`}>Free replacement requisition</a> : "After the guarantee, no replacement."}</p>}
                  {canManage && o.joining === "PENDING" && <form action={confirmJoiningAction.bind(null, requisitionId, o.id)}><button className="btn btn-sm" type="submit">Candidate confirmed the joining date</button></form>}
                  {canManage && (o.joining === "PENDING" || o.joining === "CONFIRMED") && (
                    <>
                      <form action={joinedAction.bind(null, requisitionId, o.id)} className="flex flex-wrap items-end gap-2">
                        <Field label="Joined on"><input className="input !w-44" name="joinedOn" type="date" required defaultValue={iso(o.joiningDate)} /></Field>
                        <button className="btn btn-sm btn-primary" type="submit">Mark as joined</button>
                      </form>
                      <form action={didNotJoinAction.bind(null, requisitionId, o.id)} className="flex flex-wrap items-end gap-2">
                        <Field label="Why they did not join"><input className="input !w-60" name="reason" required minLength={3} maxLength={500} /></Field>
                        <button className="btn btn-sm btn-danger" type="submit">Did not join</button>
                      </form>
                    </>
                  )}
                  {o.joining === "JOINED" && (o.invoiceId && o.invoiceId !== "pending" ? <p className="text-xs"><a className="link" href={`/app/invoices/${o.invoiceId}`}>Fee invoice{o.feePaise ? `: ₹${(o.feePaise / 100).toLocaleString("en-IN")} before GST` : ""}</a>{o.earlyExitOn && " · raise a credit note there if the fee is to be refunded"}</p> : canManage ? <form action={placementInvoiceAction.bind(null, requisitionId, o.id)}><button className="btn btn-sm" type="submit">Create the fee invoice</button></form> : null)}
                  {canManage && o.joining === "JOINED" && !o.earlyExitOn && (
                    <form action={earlyExitAction.bind(null, requisitionId, o.id)} className="flex flex-wrap items-end gap-2">
                      <Field label="Left on"><input className="input !w-44" name="exitOn" type="date" required /></Field>
                      <Field label="Why"><input className="input !w-56" name="reason" required minLength={3} maxLength={500} /></Field>
                      <button className="btn btn-sm btn-danger" type="submit">Record that they left</button>
                    </form>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {canStart && (
          <details className="rounded-lg border p-3" style={{ borderColor: "var(--line)" }}>
            <summary className="cursor-pointer text-sm font-medium">Make an offer</summary>
            <RememberForm id={`offer-new-${profileId}`} action={createOfferAction.bind(null, requisitionId, profileId)} className="mt-3 grid gap-3 sm:grid-cols-2"><OfferFields guarantee={defaultGuarantee} /><div className="sm:col-span-2"><button className="btn btn-sm btn-primary" type="submit">Draft the offer</button></div></RememberForm>
          </details>
        )}
      </div>
    </details>
  );
}
