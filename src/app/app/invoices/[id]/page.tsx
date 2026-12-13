import type { Metadata } from "next";
import { ActivityTimeline } from "@/components/activity-timeline";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { formatRupees } from "@/lib/billing/gst";
import { logoSrc } from "@/lib/account/logo";
import { paymentLines } from "@/lib/account/validate";
import { isoDate } from "@/lib/hr/dates";
import { DEFAULT_SAC, TDS_SECTIONS, balanceOf, razorpayConfig, upiUri } from "@/lib/invoicing/rules";
import { loadInvoice, settlementOf, unbilledTime } from "@/lib/invoicing/service";
import { istToday } from "@/lib/time";
import { ActionForm } from "@/components/action-form";
import { BrandMark } from "@/components/brand-mark";
import { InvoicesTabs } from "@/components/invoices-tabs";
import { LinkedTasks } from "@/components/linked-tasks";
import { Badge, Card, Field, Notice, PageHeader, fmtDate } from "@/components/ui";
import { addLineAction, addTimeAction, creditNoteAction, paymentAction, paymentLinkAction, removeLineAction, sendAction, tdsAction, voidAction } from "../billing-actions";

export const metadata: Metadata = { title: "Invoice" };

const hoursText = (m: number) => `${Math.floor(m / 60)}h ${m % 60}m`;

export default async function InvoicePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const ctx = await requireStaff();
  const [{ id }, { error }] = await Promise.all([params, searchParams]);
  const inv = await loadInvoice(db, ctx, id);
  if (!inv) notFound();
  const s = settlementOf(inv);
  const owed = balanceOf(s);
  const pay = paymentLines(inv.consultancy);
  const draft = inv.status === "DRAFT", void_ = inv.status === "VOID", live = !draft && !void_;
  const admin = ctx.role === "ADMIN";
  const upi = upiUri({ vpa: inv.consultancy.upiId, payee: inv.consultancy.name, amountPaise: owed, note: inv.number });
  const rzp = !!razorpayConfig();
  const unbilled = draft ? await unbilledTime(db, ctx, inv.clientId) : [];
  const unbilledMinutes = unbilled.reduce((n, b) => n + b.minutes, 0);
  const plan = draft ? await db.feePlan.findUnique({ where: { clientId: inv.clientId }, select: { feeModel: true, ratePaise: true } }) : null;
  const tone = inv.status === "PAID" ? "green" : inv.status === "DRAFT" || inv.status === "VOID" ? "dim" : "blue";

  return (
    <>
      <PageHeader eyebrow={inv.client.name} title={inv.number}>
        <Badge tone={tone}>{inv.status.charAt(0) + inv.status.slice(1).replace("_", " ").toLowerCase()}</Badge>
        <a className="btn btn-sm" href={`/api/invoices/${id}/pdf`} target="_blank" rel="noreferrer">Download PDF</a>
      </PageHeader>
      <InvoicesTabs active="list" />
      {error && <p role="alert" className="badge b-red mb-4" style={{ textTransform: "none", whiteSpace: "pre-line" }}>{error}</p>}
      {void_ && <div className="mb-4 max-w-3xl"><Notice tone="red">Cancelled{inv.voidedAt ? ` on ${fmtDate(inv.voidedAt)}` : ""}. {inv.voidReason}</Notice></div>}
      {draft && <div className="mb-4 max-w-3xl"><Notice>This is a draft: the client cannot see it yet. Check the lines, then send it. {inv.sourceKey?.startsWith("plan:") ? "It was drafted from the client's fee plan." : ""}</Notice></div>}

      <div className="grid gap-5 xl:grid-cols-[2fr_1fr]">
        <div className="grid content-start gap-5">
          <Card>
            <div className="mb-4 flex flex-wrap justify-between gap-4 text-sm">
              <div className="grid gap-1.5">
                <div className="eyebrow">From</div>
                <BrandMark src={logoSrc(inv.consultancy)} name={inv.consultancy.name} size={36} />
                <div className="font-semibold">{inv.consultancy.name}</div>
                {inv.consultancy.address && <div className="dim max-w-64">{inv.consultancy.address}</div>}
                <div className="dim">{inv.consultancy.gstin ? `GSTIN ${inv.consultancy.gstin}` : "GSTIN not set"}{inv.consultancy.pan ? ` · PAN ${inv.consultancy.pan}` : ""}</div>
                {(inv.consultancy.contactEmail || inv.consultancy.contactPhone) && <div className="dim">{[inv.consultancy.contactEmail, inv.consultancy.contactPhone].filter(Boolean).join(" · ")}</div>}
              </div>
              <div><div className="eyebrow">Bill to</div><div className="font-semibold">{inv.client.name}</div><div className="dim">{inv.client.gstin ? `GSTIN ${inv.client.gstin}` : "No GSTIN"} · Place of supply {inv.placeOfSupply}</div></div>
              <div><div className="eyebrow">Dates</div><div>Issued {fmtDate(inv.issueDate)}</div><div>Due {fmtDate(inv.dueDate)}</div></div>
            </div>
            <table className="table">
              <thead><tr><th>Description</th><th>SAC</th><th>Qty</th><th>Rate</th><th>Amount</th>{draft && <th />}</tr></thead>
              <tbody>
                {inv.lines.map((l) => (
                  <tr key={l.id}>
                    <td>{l.description}{l.timeEntryIds.length > 0 && <span className="faint text-xs"> · tracked time</span>}</td><td>{l.sac}</td><td>{String(l.quantity)}</td><td>{formatRupees(l.ratePaise)}</td><td>{formatRupees(l.amountPaise)}</td>
                    {draft && <td><form action={removeLineAction.bind(null, id, l.id)}><button className="btn btn-sm btn-danger" type="submit">Remove</button></form></td>}
                  </tr>
                ))}
                {inv.lines.length === 0 && <tr><td colSpan={draft ? 6 : 5} className="dim">No lines yet.</td></tr>}
              </tbody>
            </table>
            <dl className="mt-4 ml-auto grid max-w-xs gap-1.5 text-sm">
              <div className="flex justify-between"><dt className="dim">Subtotal</dt><dd>{formatRupees(inv.subtotalPaise)}</dd></div>
              {inv.igstPaise > 0 ? <div className="flex justify-between"><dt className="dim">IGST 18%</dt><dd>{formatRupees(inv.igstPaise)}</dd></div> : <><div className="flex justify-between"><dt className="dim">CGST 9%</dt><dd>{formatRupees(inv.cgstPaise)}</dd></div><div className="flex justify-between"><dt className="dim">SGST 9%</dt><dd>{formatRupees(inv.sgstPaise)}</dd></div></>}
              <div className="flex justify-between border-t pt-2 text-lg font-bold" style={{ borderColor: "var(--glass-border)" }}><dt>Total</dt><dd className="gradient-text">{formatRupees(inv.totalPaise)}</dd></div>
              {inv.creditNotes.map((c) => <div key={c.id} className="flex justify-between"><dt className="dim">Credit note {c.number}</dt><dd>- {formatRupees(c.totalPaise)}</dd></div>)}
              {inv.tdsPaise > 0 && <div className="flex justify-between"><dt className="dim">TDS deducted{inv.tdsSection ? ` (${inv.tdsSection})` : ""}</dt><dd>- {formatRupees(inv.tdsPaise)}</dd></div>}
              {s.paidPaise > 0 && <div className="flex justify-between"><dt className="dim">Received</dt><dd>- {formatRupees(s.paidPaise)}</dd></div>}
              {live && <div className="flex justify-between border-t pt-2 font-semibold" style={{ borderColor: "var(--glass-border)" }}><dt>Balance due</dt><dd>{formatRupees(owed)}</dd></div>}
            </dl>
            {(pay.length > 0 || inv.paymentLinkUrl) && (
              <div className="mt-5 border-t pt-4 text-sm" style={{ borderColor: "var(--glass-border)" }}>
                <div className="eyebrow mb-1">Pay to</div>
                {pay.map((l) => <div key={l} className="dim">{l}</div>)}
                {inv.paymentLinkUrl && live && owed > 0 && <div className="mt-1"><a className="underline" href={inv.paymentLinkUrl} target="_blank" rel="noreferrer">Online payment link</a></div>}
                {upi && live && owed > 0 && <div className="mt-1"><a className="underline" href={upi}>UPI payment link (opens a UPI app on a phone)</a></div>}
              </div>
            )}
            {inv.notes && <p className="dim mt-3 whitespace-pre-wrap text-sm">{inv.notes}</p>}
          </Card>

          {draft && (
            <Card>
              <h2 className="h-section mb-3">Add to this draft</h2>
              <div className="grid gap-5 lg:grid-cols-2">
                <ActionForm action={addLineAction.bind(null, id)} submit="Add line" resetOnOk>
                  <Field label="Description"><input className="input" name="description" required maxLength={300} placeholder="Placement fee: Senior Accountant" /></Field>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label="Quantity"><input className="input" name="quantity" inputMode="decimal" defaultValue="1" /></Field>
                    <Field label="Rate (₹)"><input className="input" name="rate" inputMode="decimal" required /></Field>
                    <Field label="SAC"><input className="input" name="sac" defaultValue={DEFAULT_SAC} /></Field>
                  </div>
                </ActionForm>
                <div>
                  <h3 className="mb-1 text-sm font-semibold">Tracked time</h3>
                  {unbilledMinutes > 0 ? (
                    <>
                      <p className="dim mb-3 text-sm">{hoursText(unbilledMinutes)} of billable time on {unbilled.length} task{unbilled.length === 1 ? "" : "s"} has not been invoiced yet.</p>
                      <ActionForm action={addTimeAction.bind(null, id)} submit="Add time as lines">
                        <Field label="Hourly rate (₹, before GST)"><input className="input" name="rate" inputMode="decimal" required defaultValue={plan?.feeModel === "HOURLY" ? String(plan.ratePaise / 100) : ""} /></Field>
                      </ActionForm>
                    </>
                  ) : <p className="dim text-sm">No billable tracked time is waiting for this client.</p>}
                </div>
              </div>
            </Card>
          )}
        </div>

        <div className="grid content-start gap-5">
          {!void_ && inv.lines.length > 0 && owed > 0 && (
            <Card>
              <h2 className="h-section mb-1">{draft ? "Send to the client" : "Send again"}</h2>
              <p className="dim mb-3 text-sm">{draft ? "Marks the invoice as sent and tells the client's contacts, with a link to see it, download it and pay." : "Sends the link again."}</p>
              <ActionForm action={sendAction.bind(null, id)} submit={draft ? "Send invoice" : "Send again"}>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="email" defaultChecked /> Email</label>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="whatsapp" defaultChecked /> WhatsApp</label>
              </ActionForm>
              {inv.shareToken && <p className="faint mt-2 break-all text-xs">Client link: /inv/{inv.shareToken}</p>}
              {!draft && (
                <div className="mt-3 border-t pt-3 text-sm" style={{ borderColor: "var(--glass-border)" }}>
                  {inv.paymentLinkUrl ? <p className="dim mb-2">Online link: <a className="underline" href={inv.paymentLinkUrl} target="_blank" rel="noreferrer">{inv.paymentLinkUrl}</a></p> : <p className="dim mb-2">No online payment link yet.</p>}
                  {rzp ? <form action={paymentLinkAction.bind(null, id)}><button className="btn btn-sm" type="submit">{inv.paymentLinkUrl ? "Make a new link for the balance" : "Make an online payment link"}</button></form> : <p className="faint text-xs">Online payment links need Razorpay: add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to the server settings. The UPI details above work without it.</p>}
                </div>
              )}
            </Card>
          )}

          {live && (
            <Card className="content-start">
              <h2 className="h-section">Payments</h2>
              <p className="dim mb-3 text-sm">Balance due <strong>{formatRupees(owed)}</strong></p>
              <ul className="mb-4 grid gap-1.5 text-sm">
                {inv.payments.map((p) => (
                  <li key={p.id} className="flex flex-wrap justify-between gap-2">
                    <span>{fmtDate(p.paidAt)} · {p.method}{p.receipt && <> · <a className="underline" href={`/api/invoices/${id}/pdf?receipt=${p.receipt.id}`} target="_blank" rel="noreferrer">Receipt {p.receipt.number}</a></>}</span>
                    <span>{formatRupees(p.amountPaise)}</span>
                  </li>
                ))}
                {inv.payments.length === 0 && <li className="dim">No payments yet.</li>}
              </ul>
              {owed > 0 && (
                <ActionForm action={paymentAction.bind(null, id)} submit="Record payment">
                  <Field label="Amount (₹)"><input className="input" name="amount" inputMode="decimal" required defaultValue={String(owed / 100)} /></Field>
                  <Field label="Method"><select className="input" name="method"><option value="UPI">UPI</option><option value="BANK">Bank transfer</option><option value="RAZORPAY">Razorpay</option><option value="CASH">Cash</option></select></Field>
                  <Field label="Paid on"><input className="input" type="date" name="paidOn" max={isoDate(istToday(new Date()))} defaultValue={isoDate(istToday(new Date()))} /></Field>
                  <Field label="Reference"><input className="input" name="reference" maxLength={100} /></Field>
                </ActionForm>
              )}
              {owed > 0 && <p className="faint mt-2 text-xs">A receipt is issued for each payment and emailed to the client.</p>}
            </Card>
          )}

          {live && owed + inv.tdsPaise > 0 && (
            <Card>
              <h2 className="h-section mb-1">TDS deducted by the client</h2>
              <p className="dim mb-3 text-sm">When the client pays less because they deducted tax, record it here so the balance closes. It is worked on the amount before GST ({formatRupees(inv.subtotalPaise)}): 10% would be {formatRupees(Math.round(inv.subtotalPaise / 10))}.</p>
              <ActionForm action={tdsAction.bind(null, id)} submit="Save TDS">
                <Field label="TDS amount (₹)"><input className="input" name="tds" inputMode="decimal" required defaultValue={inv.tdsPaise ? String(inv.tdsPaise / 100) : ""} /></Field>
                <Field label="Section"><select className="input" name="section" defaultValue={inv.tdsSection ?? "194J"}>{TDS_SECTIONS.map((x) => <option key={x} value={x}>{x}</option>)}</select></Field>
              </ActionForm>
            </Card>
          )}

          {admin && live && owed > 0 && (
            <Card>
              <h2 className="h-section mb-1">Credit note</h2>
              <p className="dim mb-3 text-sm">To correct or cancel an invoice that has been sent. GST is split the same way as on the invoice. Crediting all of an unpaid invoice cancels it.</p>
              <ActionForm action={creditNoteAction.bind(null, id)} submit="Issue credit note">
                <Field label="Amount to credit (₹, before GST)"><input className="input" name="amount" inputMode="decimal" /></Field>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="full" /> Credit the whole invoice (cancels it)</label>
                <Field label="Reason"><input className="input" name="reason" required maxLength={300} /></Field>
              </ActionForm>
            </Card>
          )}
          {inv.creditNotes.length > 0 && (
            <Card>
              <h2 className="h-section mb-3">Credit notes</h2>
              <ul className="grid gap-1.5 text-sm">{inv.creditNotes.map((c) => <li key={c.id} className="flex flex-wrap justify-between gap-2"><span><a className="underline" href={`/api/invoices/${id}/pdf?credit=${c.id}`} target="_blank" rel="noreferrer">{c.number}</a> <span className="dim">· {fmtDate(c.issueDate)} · {c.reason}</span></span><span>{formatRupees(c.totalPaise)}</span></li>)}</ul>
            </Card>
          )}

          {admin && draft && (
            <Card>
              <h2 className="h-section mb-1">Cancel this draft</h2>
              <p className="dim mb-3 text-sm">Made by mistake? The number stays used and shows as cancelled, and any tracked time on it is freed to be billed again.</p>
              <ActionForm action={voidAction.bind(null, id)} submit="Cancel the draft" danger><Field label="Reason"><input className="input" name="reason" required maxLength={300} /></Field></ActionForm>
            </Card>
          )}
        </div>
      </div>
      <p className="mt-4"><Link className="underline text-sm" href="/app/invoices">All invoices</Link></p>
      <LinkedTasks ctx={ctx} type="INVOICE" id={id} clientId={inv.clientId} />
      <div className="mt-6"><ActivityTimeline ctx={ctx} entity="Invoice" id={id} /></div>
    </>
  );
}
