import Link from "next/link";
import type { HiringClient } from "@/lib/services/requisition-admin";
import { PIPELINE_STAGES } from "@/lib/requisition/pipeline";
import { STAGE_LABEL } from "@/lib/requisition/stages";
import { Badge, Card, DueBadge, Empty } from "@/components/ui";

const SHORT: Record<(typeof PIPELINE_STAGES)[number], string> = { SUBMITTED: "Submitted", SHORTLISTED: "Shortlisted", INTERVIEW_SCHEDULED: "Interview", OFFERED: "Offered", JOINED: "Joined" };

/**
 * The dashboard's hiring view: every client's open requisitions side by side, each with its pipeline, so a consultant running many
 * clients can see in one glance where candidates are stuck and which client owes a review.
 */
export function HiringByClient({ clients }: { clients: HiringClient[] }) {
  const total = clients.reduce((n, c) => n + c.rows.length, 0);
  const onHold = clients.reduce((n, c) => n + c.rows.filter((r) => r.status === "ON_HOLD").length, 0);
  const waiting = clients.reduce((n, c) => n + c.awaitingClient, 0);
  return (
    <Card className="mb-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="h-section">Hiring across your clients</h2>
          <p className="faint text-xs">{total - onHold} open requisition{total - onHold === 1 ? "" : "s"}{onHold > 0 ? ` and ${onHold} on hold` : ""} across {clients.length} client{clients.length === 1 ? "" : "s"}. Each number is the candidates at that stage.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {waiting > 0 ? <Link href="/app/waiting"><Badge tone="blue">{waiting} profile{waiting === 1 ? "" : "s"} waiting on clients, view</Badge></Link> : <Badge tone="green">Nothing waiting on clients</Badge>}
          <Link href="/app/requisitions" className="gradient-text text-sm font-semibold">All requisitions</Link>
        </div>
      </div>

      {clients.length === 0 ? (
        <Empty title="No open requisitions" hint="Raise one from a client's page, or let the client raise it in their portal." />
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {clients.map((c) => (
            <section key={c.clientId} className="glass-flat p-4" aria-label={c.clientName}>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <Link href={`/app/clients/${c.clientId}`} className="font-semibold hover:underline">{c.clientName}</Link>
                <span className="faint text-xs">{c.rows.length} open{c.awaitingClient > 0 ? ` · ${c.awaitingClient} awaiting review` : ""}</span>
              </div>
              <ul className="grid gap-2">
                {c.rows.map((r) => (
                  <li key={r.id}>
                    <Link href={`/app/requisitions/${r.id}`} className="block rounded-xl px-2 py-2 hover:bg-[color:var(--pill)]">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="min-w-0 truncate text-sm font-semibold">{r.title}{r.status === "ON_HOLD" && <span className="faint ml-2 text-xs font-normal">On hold</span>}</span>
                        <span className="faint whitespace-nowrap text-xs">{r.openings} opening{r.openings === 1 ? "" : "s"}{r.ownerName ? ` · ${r.ownerName}` : ""}</span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {PIPELINE_STAGES.map((s) => (
                          <span key={s} className="badge b-dim" title={STAGE_LABEL[s]} style={r.pipeline.counts[s] === 0 ? { opacity: 0.55 } : undefined}>
                            <strong>{r.pipeline.counts[s]}</strong> {SHORT[s]}
                          </span>
                        ))}
                        {r.pipeline.oldestWaitingDays !== null && r.pipeline.oldestWaitingDays >= 1 && <Badge tone="red">Waiting {r.pipeline.oldestWaitingDays}d</Badge>}
                        {r.deadline && <DueBadge due={r.deadline} />}
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Card>
  );
}
