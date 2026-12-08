import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/context";
import { can } from "@/lib/auth/permissions";
import { FEATURES, planIncludes } from "@/lib/features/registry";
import { resolveFeature, type SettingMap } from "@/lib/features/resolve";
import { TopNav, type NavItem } from "@/components/topnav";
import { DemoBanner } from "@/components/demo-banner";
import { Tour } from "@/components/tour";
import { SearchBox } from "@/components/search-box";
import { TimerBar } from "@/components/timer-bar";
import { PaymentBanner } from "@/components/payment-banner";
import { isPlatformOwner } from "@/lib/compliance/platform";
import { paymentStatus } from "@/lib/owner/rules";
import { signOut } from "../actions-auth";

// "Reset demo data" runs from this layout and needs more than the default serverless time limit.
export const maxDuration = 300;

const initialsOf = (name: string): string => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("") || "?";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireStaff();
  const [unread, rows, billing] = await Promise.all([
    db.notification.count({ where: { channel: "IN_APP", to: ctx.userId, readAt: null, status: { not: "SKIPPED" } } }),
    db.featureSetting.findMany({ where: { consultancyId: ctx.consultancyId }, select: { scope: true, key: true, enabled: true } }),
    // T45: only a customer's admins are told about a late payment, and the demo is never billed.
    ctx.role === "ADMIN" && !ctx.isDemo ? db.consultancy.findUnique({ where: { id: ctx.consultancyId }, select: { paidUntil: true, overdueSince: true } }) : null,
  ]);
  const pay = billing ? paymentStatus(billing) : null;
  const account: SettingMap = {};
  for (const r of rows) if (r.scope === "ACCOUNT") (account as Record<string, boolean>)[r.key] = r.enabled;

  // A module stays in the menu if it is on for the account, or switched on for at least one client.
  const visible = (key: (typeof FEATURES)[number]["key"]): boolean => {
    const def = FEATURES.find((f) => f.key === key)!;
    if (!planIncludes(ctx.plan, def.minPlan)) return false;
    if (resolveFeature(key, ctx.plan, account).enabled) return true;
    return rows.some((r) => r.scope !== "ACCOUNT" && r.key === key && r.enabled);
  };

  const items: NavItem[] = [
    { href: "/app", label: "Dashboard" },
    { href: "/app/clients", label: "Clients" },
    { href: "/app/tasks", label: "Tasks" },
    { href: "/app/candidates", label: "Candidates" },
    ...(visible("compliance_calendar") ? [{ href: "/app/compliance", label: "Compliance" }] : []),
    ...(visible("requisition_tracker") ? [{ href: "/app/requisitions", label: "Requisitions" }, { href: "/app/waiting", label: "Waiting on client" }, { href: "/app/performance", label: "Performance" }, { href: "/app/interviews", label: "Interviews" }, { href: "/app/offers", label: "Offers" }] : []),
    ...(visible("time_tracking") ? [{ href: "/app/time", label: "Time" }] : []),
    ...(visible("invoicing") ? [{ href: "/app/invoices", label: "Invoices" }, { href: "/app/placements", label: "Placements" }] : []),
    ...(visible("analytics") ? [{ href: "/app/analytics", label: "Reports" }] : []),
    ...(visible("client_portal") ? [{ href: "/app/portal", label: "Portal" }] : []),
    { href: "/app/documents", label: "Documents" },
    ...(visible("staff_profiles") || visible("document_vault") ? [{ href: visible("staff_profiles") ? "/app/employees" : "/app/vault", label: "People" }] : []),
    ...(can(ctx.role, "team.manage") ? [{ href: "/app/team", label: "Team" }] : []),
    ...(isPlatformOwner(ctx) ? [{ href: "/owner", label: "Owner" }] : []),
  ];

  return (
    <div className="frame">
      {ctx.isDemo && <DemoBanner canReset={ctx.role === "ADMIN"} />}
      <TopNav items={items} brand={ctx.consultancyName} initials={initialsOf(ctx.name)} who={`${ctx.name} · ${ctx.role === "ADMIN" ? "Admin" : "Consultant"}`} unread={unread} showSettings={ctx.role === "ADMIN"} signOut={signOut} search={<SearchBox />} />
      {pay && (pay.state === "DUE" || pay.state === "OVERDUE") && <PaymentBanner state={pay.state} daysLate={pay.daysLate} until={billing?.paidUntil ?? null} />}
      <main className="min-w-0">{visible("time_tracking") && <TimerBar ctx={ctx} />}{children}</main>
      {ctx.isDemo && <Tour isAdmin={ctx.role === "ADMIN"} />}
    </div>
  );
}
