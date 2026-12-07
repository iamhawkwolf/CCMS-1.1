import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { renderInApp } from "@/lib/inapp";
import { Badge, Card, Empty, Field, PageHeader, fmtDate } from "@/components/ui";
import { can } from "@/lib/auth/permissions";
import { PrefsForm } from "@/components/prefs-form";
import { getPrefs } from "@/lib/portal/service";
import { KINDS, KIND_LABEL, STAFF_MUTABLE, PAGE_SIZE, isKind, type Kind } from "@/lib/notifications/rules";
import { deliveryReport, inboxPage, listOptOuts } from "@/lib/notifications/service";
import { markAllRead, removeOptOutAction, retryAction, saveWhatsAppNumber, staffPrefsAction } from "./actions";

export const metadata: Metadata = { title: "Inbox" };

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string; tab?: string; kind?: string; unread?: string; before?: string; retried?: string }> }) {
  const ctx = await requireStaff();
  const sp = await searchParams;
  const { error, saved } = sp;
  const isAdmin = can(ctx.role, "notifications.manage");
  const tab = sp.tab === "prefs" ? "prefs" : sp.tab === "delivery" && isAdmin ? "delivery" : "inbox";
  const kind: Kind | null = sp.kind && isKind(sp.kind) ? sp.kind : null;
  const before = sp.before && !Number.isNaN(Date.parse(sp.before)) ? new Date(sp.before) : null;
  const [page, me, unread] = await Promise.all([
    tab === "inbox" ? inboxPage(db, ctx.userId, { kind, unreadOnly: sp.unread === "1", before, take: PAGE_SIZE }) : Promise.resolve({ items: [], next: null as Date | null }),
    db.user.findUniqueOrThrow({ where: { id: ctx.userId }, select: { phone: true } }),
    db.notification.count({ where: { channel: "IN_APP", to: ctx.userId, readAt: null, status: { not: "SKIPPED" } } }),
  ]);
  const items = page.items;
  const q = (extra: Record<string, string>) => `/app/inbox?${new URLSearchParams({ ...(kind ? { kind } : {}), ...(sp.unread === "1" ? { unread: "1" } : {}), ...extra }).toString()}`;
  const tabLink = (t: string, label: string) => <Link href={t === "inbox" ? "/app/inbox" : `/app/inbox?tab=${t}`} className="tab" aria-current={tab === t ? "page" : undefined}>{label}</Link>;

  return (
    <>
      <PageHeader eyebrow="Inbox" title={unread ? `${unread} new` : "You're up to date"}>
        {unread > 0 && <form action={markAllRead}><button className="btn btn-sm" type="submit">Mark all read</button></form>}
      </PageHeader>
      <nav className="tabs mb-5" aria-label="Notifications">{tabLink("inbox", "Inbox")}{tabLink("prefs", "Preferences")}{isAdmin && tabLink("delivery", "Delivery")}</nav>
      {tab === "prefs" && <PrefsTab userId={ctx.userId} />}
      {tab === "delivery" && <DeliveryTab ctx={ctx} retried={sp.retried} />}
      {tab === "inbox" && <>
      <Card className="mb-5">
        <form action={saveWhatsAppNumber} className="flex flex-wrap items-end gap-3">
          <div className="min-w-56 flex-1">
            <Field label="Get these alerts on WhatsApp too" hint={me.phone ? "Deadline alerts are also sent to this number between 9 am and 8 pm IST. Reply STOP to a message to opt out." : "Add your mobile number to receive deadline alerts on WhatsApp. Leave blank to use the inbox only."}>
              <input className="input" name="phone" inputMode="tel" placeholder="98765 43210" defaultValue={me.phone ? me.phone.replace(/^91/, "") : ""} />
            </Field>
          </div>
          <button className="btn btn-sm" type="submit">Save number</button>
        </form>
        {error && <p role="alert" className="badge b-red mt-3" style={{ textTransform: "none" }}>{error}</p>}
        {saved && <p className="badge b-green mt-3" style={{ textTransform: "none" }}>Saved</p>}
      </Card>
      <div className="mb-3 flex flex-wrap gap-2 text-sm">
        <Link className="btn btn-sm" href={q({})} aria-current={!kind ? "true" : undefined}>All</Link>
        {KINDS.map((k) => <Link key={k} className="btn btn-sm" href={q({ kind: k })} aria-current={kind === k ? "true" : undefined}>{KIND_LABEL[k]}</Link>)}
        <Link className="btn btn-sm" href={sp.unread === "1" ? q({}).replace(/[?&]unread=1/, "") : q({ unread: "1" })}>{sp.unread === "1" ? "Show read too" : "Unread only"}</Link>
      </div>
      {items.length === 0 ? <Empty title="Nothing here yet" hint="Deadline alerts and client activity show up here." /> : (
        <Card className="!p-2">
          <ul>
            {items.map((n) => {
              const v = renderInApp(n.template, n.payload);
              const body = (
                <div className="flex items-start justify-between gap-4 px-4 py-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {!n.readAt && <Badge tone="blue">New</Badge>}
                      <span className="font-semibold">{v.title}</span>
                    </div>
                    {v.body && <p className="dim text-sm">{v.body}</p>}
                  </div>
                  <span className="faint shrink-0 text-xs">{fmtDate(n.createdAt)}</span>
                </div>
              );
              return (
                <li key={n.id} className="border-t first:border-t-0" style={{ borderColor: "var(--glass-border)" }}>
                  {v.href ? <Link href={v.href} className="block rounded-xl hover:bg-white/5">{body}</Link> : body}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      {page.next && <p className="mt-4 text-center"><Link className="btn btn-sm" href={q({ before: page.next.toISOString() })}>Older</Link></p>}
      </>}
    </>
  );
}

async function PrefsTab({ userId }: { userId: string }) {
  const prefs = await getPrefs(db, userId);
  return <Card><PrefsForm action={staffPrefsAction} prefs={prefs} mutable={STAFF_MUTABLE} /></Card>;
}

async function DeliveryTab({ ctx, retried }: { ctx: Awaited<ReturnType<typeof requireStaff>>; retried?: string }) {
  const [rep, optouts] = await Promise.all([deliveryReport(db, ctx), listOptOuts(db, ctx)]);
  const c = rep.counts;
  return (
    <div className="grid gap-5">
      {retried !== undefined && <p className="badge b-green" style={{ textTransform: "none" }}>{retried} message(s) put back in the queue</p>}
      <Card>
        <h2 className="h-section mb-2">Last 7 days, email and WhatsApp</h2>
        <p className="text-sm">Sent {(c.SENT ?? 0) + (c.DELIVERED ?? 0) + (c.READ ?? 0)} · Waiting {rep.waiting} · Failed {c.FAILED ?? 0} · Skipped on purpose {c.SKIPPED ?? 0}</p>
      </Card>
      <Card>
        <div className="mb-2 flex items-center justify-between"><h2 className="h-section">Needs a look</h2>{(c.FAILED ?? 0) > 0 && <form action={retryAction}><input type="hidden" name="id" value="all" /><button className="btn btn-sm" type="submit">Retry all failed</button></form>}</div>
        {rep.problems.length === 0 ? <p className="dim text-sm">Nothing failed or stuck.</p> : (
          <ul className="grid gap-3">
            {rep.problems.map((p) => (
              <li key={p.id} className="text-sm">
                <div className="flex flex-wrap items-center gap-2"><Badge tone={p.status === "FAILED" ? "red" : "blue"}>{p.status.toLowerCase()}</Badge><span className="font-semibold">{p.template.replace(/_/g, " ")}</span><span className="dim">{p.channel === "EMAIL" ? "email" : "WhatsApp"} to {p.to}</span><span className="faint text-xs">{fmtDate(p.createdAt)} · {p.attempts} tries</span></div>
                {p.why && <p className="dim">{p.why.what}{p.why.fix ? `. ${p.why.fix}` : ""}</p>}
                {(p.why?.retryable ?? true) && <form action={retryAction} className="mt-1"><input type="hidden" name="id" value={p.id} /><button className="btn btn-sm" type="submit">Retry now</button></form>}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card>
        <h2 className="h-section mb-2">Unsubscribed email addresses</h2>
        {optouts.length === 0 ? <p className="dim text-sm">Nobody has unsubscribed.</p> : (
          <ul className="grid gap-2 text-sm">{optouts.map((o) => <li key={o.email} className="flex items-center justify-between gap-3"><span>{o.email} <span className="faint text-xs">{fmtDate(o.createdAt)}</span></span><form action={removeOptOutAction}><input type="hidden" name="email" value={o.email} /><button className="btn btn-sm" type="submit">Allow emails again</button></form></li>)}</ul>
        )}
      </Card>
    </div>
  );
}
