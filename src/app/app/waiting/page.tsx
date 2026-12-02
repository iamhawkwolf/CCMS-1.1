import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { requisitionClientIds } from "@/lib/services/requisition-admin";
import { chaseStep, daysWaiting } from "@/lib/requisition/review";
import { Badge, Card, Empty, PageHeader, fmtDate } from "@/components/ui";

export const metadata: Metadata = { title: "Waiting on client" };

const LIMIT = 300;

// T9.6: every candidate a client has not yet reviewed, across all the clients this person works with, longest wait first.
export default async function Waiting({ searchParams }: { searchParams: Promise<{ mine?: string }> }) {
  const ctx = await requireStaff();
  const { mine } = await searchParams;
  const ids = await requisitionClientIds(ctx);
  const rows = await db.profile.findMany({
    where: { stage: "SUBMITTED", requisition: { clientId: { in: ids }, status: "OPEN", ...(mine === "1" ? { ownerId: ctx.userId } : {}) } },
    orderBy: { submittedAt: "asc" },
    take: LIMIT,
    select: { id: true, name: true, submittedAt: true, reminderCount: true, lastReminderAt: true, requisition: { select: { id: true, title: true, client: { select: { id: true, name: true, reviewReminderDays: true } }, owner: { select: { name: true } } } } },
  });
  const now = new Date();
  const items = rows.map((r) => ({ ...r, days: daysWaiting(r.submittedAt, now) })).sort((a, b) => b.days - a.days || a.name.localeCompare(b.name));
  const byClient = new Map<string, number>();
  for (const r of items) byClient.set(r.requisition.client.name, (byClient.get(r.requisition.client.name) ?? 0) + 1);

  return (
    <>
      <PageHeader eyebrow="Requisitions" title="Waiting on the client">
        <Link href={mine === "1" ? "/app/waiting" : "/app/waiting?mine=1"} className="chip" aria-current={mine === "1" ? "true" : undefined}>Only my requisitions</Link>
      </PageHeader>
      {items.length === 0 ? <Empty title="Nothing is waiting" hint="Every candidate you have submitted has been reviewed." /> : (
        <>
          <p className="dim mb-3 text-sm">{items.length} candidate{items.length === 1 ? "" : "s"} across {byClient.size} client{byClient.size === 1 ? "" : "s"}: {[...byClient].map(([n, c]) => `${n} (${c})`).join(", ")}.</p>
          <Card className="overflow-x-auto !p-2">
            <table className="table">
              <thead><tr><th>Candidate</th><th>Role</th><th>Client</th><th>Recruiter</th><th>Submitted</th><th>Waiting</th><th>Chasers</th></tr></thead>
              <tbody>
                {items.map((r) => {
                  const next = chaseStep(r.days, r.requisition.client.reviewReminderDays, r.reminderCount);
                  return (
                    <tr key={r.id}>
                      <td className="font-semibold">{r.name}</td>
                      <td><Link href={`/app/requisitions/${r.requisition.id}`} className="hover:underline">{r.requisition.title}</Link></td>
                      <td>{r.requisition.client.name}</td>
                      <td>{r.requisition.owner?.name ?? <span className="faint">Not assigned</span>}</td>
                      <td className="dim text-sm">{fmtDate(r.submittedAt)}</td>
                      <td><Badge tone={r.days >= r.requisition.client.reviewReminderDays * 2 ? "red" : r.days >= r.requisition.client.reviewReminderDays ? "blue" : "dim"}>{r.days} day{r.days === 1 ? "" : "s"}</Badge></td>
                      <td className="text-sm">{r.reminderCount === 0 ? <span className="faint">{next === "first" ? "Due next run" : "None yet"}</span> : r.reminderCount >= 3 ? "Admins told" : `${r.reminderCount} sent`}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
          {rows.length === LIMIT && <p className="faint mt-3 text-xs">Showing the first {LIMIT}.</p>}
        </>
      )}
    </>
  );
}
