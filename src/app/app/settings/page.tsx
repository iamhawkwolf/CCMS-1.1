import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/context";
import { featuresFor } from "@/lib/features/server";
import { FEATURES, PLAN_LIMITS, PLAN_ORDER, planIncludes } from "@/lib/features/registry";
import { FeatureSwitches } from "@/components/feature-switches";
import { STATES } from "@/lib/compliance/rules";
import { Badge, Card, PageHeader, fmtDate } from "@/components/ui";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const ctx = await requireAdmin();
  const [states, log, team, clientCount, biz, jobs, failed] = await Promise.all([
    featuresFor(ctx.consultancyId, ctx.plan),
    db.featureChangeLog.findMany({ where: { consultancyId: ctx.consultancyId }, orderBy: { changedAt: "desc" }, take: 12 }),
    db.user.findMany({ where: { consultancyId: ctx.consultancyId, role: { not: "CLIENT_USER" } }, orderBy: { createdAt: "asc" } }),
    db.client.count({ where: { consultancyId: ctx.consultancyId } }),
    db.consultancy.findUniqueOrThrow({ where: { id: ctx.consultancyId } }),
    db.jobState.findMany({ orderBy: { name: "asc" }, select: { name: true, lastFinishedAt: true, lastOk: true } }),
    db.notification.count({ where: { consultancyId: ctx.consultancyId, channel: "WHATSAPP", status: "FAILED" } }),
  ]);
  const heartbeat = jobs.find((j) => j.name === "deliver")?.lastFinishedAt;
  const running = !!heartbeat && Date.now() - heartbeat.getTime() < 10 * 60_000;
  const names = new Map(team.map((u) => [u.id, u.name]));
  const limits = PLAN_LIMITS[ctx.plan];

  return (
    <>
      <PageHeader eyebrow="Settings" title="Plan, team and feature switches" />

      <div className="grid gap-5 xl:grid-cols-[2fr_1fr]">
        <div className="grid gap-5">
          <Card>
            <h2 className="h-section">Feature defaults</h2>
            <p className="dim mb-4 mt-1 text-sm">These apply to every client. Override any of them on a client's own page. Turning a feature off hides it and stops its reminders, and keeps all existing data.</p>
            <FeatureSwitches states={states} scope="ACCOUNT" />
          </Card>

          <Card>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="h-section">Consultancy profile</h2>
              <Link href="/app/settings/account" className="btn btn-sm">Edit profile and logo</Link>
            </div>
            <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
              <div><dt className="faint text-xs">Name</dt><dd>{biz.name}</dd></div>
              <div><dt className="faint text-xs">State</dt><dd>{biz.state ? (STATES[biz.state] ?? biz.state) : <span className="faint">Not set</span>}</dd></div>
              <div><dt className="faint text-xs">GSTIN</dt><dd>{biz.gstin ?? <span className="faint">Not set</span>}</dd></div>
              <div><dt className="faint text-xs">Logo</dt><dd>{biz.logoKey ? "Uploaded" : <span className="faint">Not uploaded</span>}</dd></div>
              <div><dt className="faint text-xs">Pay-to details</dt><dd>{biz.bankAccountNo || biz.upiId ? "Added" : <span className="faint">Not added</span>}</dd></div>
            </dl>
          </Card>

          <Card>
            <h2 className="h-section mb-3">Change log</h2>
            {log.length === 0 ? <p className="dim text-sm">No changes yet.</p> : (
              <table className="table">
                <thead><tr><th>When</th><th>Who</th><th>Switch</th><th>Change</th></tr></thead>
                <tbody>
                  {log.map((l) => (
                    <tr key={l.id}>
                      <td>{fmtDate(l.changedAt)}</td>
                      <td>{names.get(l.changedById) ?? "Unknown"}</td>
                      <td>{l.key}{l.clientId ? <span className="faint"> (client)</span> : null}</td>
                      <td>{l.oldValue === l.newValue ? <Badge tone="blue">Reset to default</Badge> : <Badge tone={l.newValue ? "green" : "dim"}>{l.newValue ? "Turned on" : "Turned off"}</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </div>

        <div className="grid content-start gap-5">
          <Card>
            <div className="eyebrow">Your plan</div>
            <div className="gradient-text mt-1 text-3xl font-extrabold">{ctx.plan[0]}{ctx.plan.slice(1).toLowerCase()}</div>
            <p className="dim mt-1 text-sm">₹{limits.priceRupeesPerMonth.toLocaleString("en-IN")} per month</p>
            <dl className="mt-4 grid gap-2 text-sm">
              <div className="flex justify-between"><dt className="dim">Clients</dt><dd>{clientCount} / {limits.maxClients ?? "unlimited"}</dd></div>
              <div className="flex justify-between"><dt className="dim">Team</dt><dd>{team.length} / {limits.maxTeamMembers ?? "unlimited"}</dd></div>
            </dl>
            <h3 className="eyebrow mt-4">What it includes</h3>
            <ul className="mt-2 grid gap-1.5 text-sm">
              {FEATURES.map((f) => {
                const has = planIncludes(ctx.plan, f.minPlan);
                const need = PLAN_ORDER.find((p) => planIncludes(p, f.minPlan))!;
                return (
                  <li key={f.key} className="flex items-center justify-between gap-2">
                    <span className={has ? "" : "faint"}>{f.label}</span>
                    {has ? <Badge tone="green">Included</Badge> : <span className="faint text-xs">{need[0]}{need.slice(1).toLowerCase()} plan</span>}
                  </li>
                );
              })}
            </ul>
          </Card>
          <Card>
            <div className="flex items-center justify-between gap-2">
              <h2 className="h-section">Automation</h2>
              {running ? <Badge tone="green">Running</Badge> : <Badge tone="red">Not running</Badge>}
            </div>
            <p className="dim mb-3 mt-1 text-sm">{running ? "Reminders and alerts are being sent on schedule." : "The scheduler has not run in the last 10 minutes, so no reminders or alerts are going out."}</p>
            <ul className="grid gap-1.5 text-sm">
              {jobs.map((j) => (
                <li key={j.name} className="flex items-center justify-between gap-2"><span className="dim">{j.name.replace(/-/g, " ")}</span><span className="faint text-xs">{j.lastFinishedAt ? `${j.lastOk ? "" : "failed · "}${fmtDate(j.lastFinishedAt)}` : "never run"}</span></li>
              ))}
            </ul>
            {failed > 0 && <p className="mt-3 text-sm"><Badge tone="red">{failed} WhatsApp message{failed === 1 ? "" : "s"} failed</Badge></p>}
          </Card>
          <Card>
            <div className="mb-3 flex items-center justify-between gap-2"><h2 className="h-section">Team</h2><Link href="/app/team" className="gradient-text text-sm font-semibold">Manage</Link></div>
            <ul className="grid gap-2 text-sm">
              {team.map((u) => (
                <li key={u.id} className="flex items-center justify-between gap-2"><span>{u.name}</span><Badge tone={u.role === "ADMIN" ? "blue" : "dim"}>{u.role === "ADMIN" ? "Admin" : "Consultant"}</Badge></li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
