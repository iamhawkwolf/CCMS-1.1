import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { requisitionClientIds } from "@/lib/services/requisition-admin";
import { JOINING_LABEL, STATUS_LABEL, nextStep } from "@/lib/offer/rules";
import { Badge, Card, DueBadge, Empty, PageHeader, fmtDate } from "@/components/ui";

export const metadata: Metadata = { title: "Offers" };

const VIEWS = [
  { key: "open", label: "In progress", where: { status: { in: ["DRAFT", "PENDING_APPROVAL", "CHANGES_REQUESTED", "APPROVED", "SENT"] } } },
  { key: "joining", label: "Accepted, not joined", where: { status: "ACCEPTED", joining: { in: ["PENDING", "CONFIRMED"] } } },
  { key: "joined", label: "Joined", where: { status: "ACCEPTED", joining: "JOINED" } },
  { key: "closed", label: "Declined or lapsed", where: { OR: [{ status: { in: ["DECLINED", "LAPSED", "WITHDRAWN"] } }, { joining: "DID_NOT_JOIN" }] } },
] as const;

// T11.8: every offer across the clients this person works with.
export default async function OffersPage({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const ctx = await requireStaff();
  const { v } = await searchParams;
  const view = VIEWS.find((x) => x.key === v) ?? VIEWS[0];
  const ids = await requisitionClientIds(ctx);
  const scope = { consultancyId: ctx.consultancyId, profile: { requisition: { clientId: { in: ids } } } };
  const [rows, counts] = await Promise.all([
    db.offer.findMany({ where: { ...scope, ...(view.where as object) }, orderBy: [{ validUntil: "asc" }, { createdAt: "desc" }], take: 200, include: { profile: { select: { name: true, requisition: { select: { id: true, title: true, client: { select: { name: true } }, owner: { select: { name: true } } } } } } } }),
    Promise.all(VIEWS.map((x) => db.offer.count({ where: { ...scope, ...(x.where as object) } }))),
  ]);

  return (
    <>
      <PageHeader eyebrow="Hiring" title="Offers" />
      <div className="mb-4 flex flex-wrap gap-2" aria-label="Offer views">
        {VIEWS.map((x, i) => <Link key={x.key} href={`/app/offers?v=${x.key}`} className="chip" aria-current={view.key === x.key ? "true" : undefined}>{x.label} <span className="faint">{counts[i]}</span></Link>)}
      </div>
      {rows.length === 0 ? <Empty title="No offers here" hint="Make an offer from a candidate who has been interviewed." /> : (
        <Card className="overflow-x-auto !p-2">
          <table className="table">
            <thead><tr><th>Candidate</th><th>Role and client</th><th>Offer</th><th>Status</th><th>Joining</th><th>Open until</th><th>Recruiter</th><th>Next step</th></tr></thead>
            <tbody>
              {rows.map((o) => (
                <tr key={o.id}>
                  <td className="font-semibold">{o.profile.name}</td>
                  <td><Link href={`/app/requisitions/${o.profile.requisition.id}`} className="hover:underline">{o.profile.requisition.title}</Link><div className="faint text-xs">{o.profile.requisition.client.name}</div></td>
                  <td className="text-sm">{o.designation}<div className="faint text-xs">₹{o.ctc.toLocaleString("en-IN")} a year</div></td>
                  <td><Badge tone={o.status === "ACCEPTED" ? "green" : o.status === "SENT" || o.status === "PENDING_APPROVAL" ? "blue" : "dim"}>{STATUS_LABEL[o.status]}</Badge></td>
                  <td className="text-sm">{fmtDate(o.joiningDate)}<div className="faint text-xs">{o.status === "ACCEPTED" ? JOINING_LABEL[o.joining] : ""}</div></td>
                  <td>{o.status === "SENT" ? <DueBadge due={o.validUntil} /> : <span className="dim text-sm">{fmtDate(o.validUntil)}</span>}</td>
                  <td className="text-sm">{o.profile.requisition.owner?.name ?? <span className="faint">Not assigned</span>}</td>
                  <td className="text-sm">{nextStep(o.status, o.joining) ? <Link href={`/app/requisitions/${o.profile.requisition.id}#sec-profiles`} className="accent hover:underline">{nextStep(o.status, o.joining)}</Link> : <span className="faint">-</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}
