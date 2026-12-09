import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { PausedCard } from "@/components/paused-card";
import { consultancyPaused } from "@/lib/owner/paused";
import { logoSrc, safeBrandColor } from "@/lib/account/logo";
import { paymentLines } from "@/lib/account/validate";
import { formatRupees } from "@/lib/billing/gst";
import { balanceOf, upiUri } from "@/lib/invoicing/rules";
import { loadByToken } from "@/lib/invoicing/public";
import { settlementOf } from "@/lib/invoicing/service";
import { BrandMark } from "@/components/brand-mark";
import { fmtDate } from "@/components/ui";

export const metadata: Metadata = { title: "Invoice", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

// The client's own page for one invoice: see it, download it, pay it, and find its receipts. Reached only by the secret link sent to them.
export default async function PublicInvoice({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const inv = await loadByToken(db, token);
  if (!inv) notFound();
  if (await consultancyPaused(inv.consultancyId)) return <PausedCard />;
  const c = inv.consultancy;
  const owed = balanceOf(settlementOf(inv));
  const accent = safeBrandColor(c.brandColor);
  const pay = paymentLines(c);
  const upi = upiUri({ vpa: c.upiId, payee: c.name, amountPaise: owed, note: inv.number });
  const cancelled = inv.status === "VOID";
  const q = (k: string, v: string) => `/inv/${token}/pdf?${k}=${v}`;

  return (
    <main className="mx-auto my-8 max-w-3xl p-4">
      <article className="glass p-8" style={{ borderTop: accent ? `4px solid ${accent}` : undefined }}>
        <div className="mb-4 flex items-center gap-3"><BrandMark src={logoSrc(c)} name={c.name} size={36} /><div><p className="eyebrow">{c.name}</p><h1 className="h-display">Invoice {inv.number}</h1></div></div>
        <p className="dim text-sm">For {inv.client.name} · issued {fmtDate(inv.issueDate)} · due {fmtDate(inv.dueDate)}</p>

        {cancelled ? <p className="badge b-red mt-4" style={{ textTransform: "none" }}>This invoice was cancelled. {inv.voidReason}</p> : (
          <div className="mt-5 rounded-xl p-4" style={{ background: "var(--glass-bg, rgba(127,127,127,.08))" }}>
            {owed > 0 ? <><div className="dim text-sm">Amount due</div><div className="text-3xl font-bold">{formatRupees(owed)}</div></> : <div className="text-lg font-semibold">Paid in full. Thank you.</div>}
            {owed > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {inv.paymentLinkUrl && <a className="btn btn-primary" href={inv.paymentLinkUrl} rel="noreferrer">Pay online</a>}
                {upi && <a className="btn" href={upi}>Pay with a UPI app</a>}
                <a className="btn" href={`/inv/${token}/pdf`} target="_blank" rel="noreferrer">Download invoice (PDF)</a>
              </div>
            )}
            {owed === 0 && <div className="mt-3"><a className="btn" href={`/inv/${token}/pdf`} target="_blank" rel="noreferrer">Download invoice (PDF)</a></div>}
          </div>
        )}

        <table className="table mt-6">
          <thead><tr><th>Description</th><th>Qty</th><th>Rate</th><th>Amount</th></tr></thead>
          <tbody>{inv.lines.map((l) => <tr key={l.id}><td>{l.description}</td><td>{String(l.quantity)}</td><td>{formatRupees(l.ratePaise)}</td><td>{formatRupees(l.amountPaise)}</td></tr>)}</tbody>
        </table>
        <dl className="mt-4 ml-auto grid max-w-xs gap-1.5 text-sm">
          <div className="flex justify-between"><dt className="dim">Subtotal</dt><dd>{formatRupees(inv.subtotalPaise)}</dd></div>
          {inv.igstPaise > 0 ? <div className="flex justify-between"><dt className="dim">IGST 18%</dt><dd>{formatRupees(inv.igstPaise)}</dd></div> : <><div className="flex justify-between"><dt className="dim">CGST 9%</dt><dd>{formatRupees(inv.cgstPaise)}</dd></div><div className="flex justify-between"><dt className="dim">SGST 9%</dt><dd>{formatRupees(inv.sgstPaise)}</dd></div></>}
          <div className="flex justify-between border-t pt-2 font-bold" style={{ borderColor: "var(--glass-border)" }}><dt>Total</dt><dd>{formatRupees(inv.totalPaise)}</dd></div>
          {inv.creditNotes.map((n) => <div key={n.id} className="flex justify-between"><dt className="dim">Credit note {n.number}</dt><dd>- {formatRupees(n.totalPaise)}</dd></div>)}
          {inv.tdsPaise > 0 && <div className="flex justify-between"><dt className="dim">TDS deducted</dt><dd>- {formatRupees(inv.tdsPaise)}</dd></div>}
          {inv.payments.length > 0 && <div className="flex justify-between"><dt className="dim">Received</dt><dd>- {formatRupees(inv.payments.reduce((a, p) => a + p.amountPaise, 0))}</dd></div>}
        </dl>

        {pay.length > 0 && owed > 0 && !cancelled && (
          <div className="mt-6 border-t pt-4 text-sm" style={{ borderColor: "var(--glass-border)" }}>
            <div className="eyebrow mb-1">Pay by bank transfer or UPI</div>
            {pay.map((l) => <div key={l} className="dim">{l}</div>)}
            <div className="faint mt-1 text-xs">Please quote {inv.number}.</div>
          </div>
        )}

        {(inv.receipts.length > 0 || inv.creditNotes.length > 0) && (
          <div className="mt-6 border-t pt-4 text-sm" style={{ borderColor: "var(--glass-border)" }}>
            <div className="eyebrow mb-1">Receipts and credit notes</div>
            <ul className="grid gap-1">
              {inv.receipts.map((r) => <li key={r.id}><a className="underline" href={q("receipt", r.id)} target="_blank" rel="noreferrer">Receipt {r.number}</a> <span className="dim">· {fmtDate(r.issuedAt)} · {formatRupees(r.amountPaise)}</span></li>)}
              {inv.creditNotes.map((n) => <li key={n.id}><a className="underline" href={q("credit", n.id)} target="_blank" rel="noreferrer">Credit note {n.number}</a> <span className="dim">· {fmtDate(n.issueDate)}</span></li>)}
            </ul>
          </div>
        )}
      </article>
      <p className="faint mt-4 text-center text-xs">Sent by {c.name}{c.contactEmail ? ` · ${c.contactEmail}` : ""}{c.contactPhone ? ` · ${c.contactPhone}` : ""}</p>
    </main>
  );
}
