import Link from "next/link";

const TABS = [
  { id: "requests", href: "/app/leave", label: "Requests" },
  { id: "calendar", href: "/app/leave/calendar", label: "Team calendar" },
  { id: "summary", href: "/app/leave/summary", label: "Monthly summary" },
  { id: "policy", href: "/app/leave/policy", label: "Policy and holidays" },
  { id: "attendance", href: "/app/leave/attendance", label: "Attendance files" },
] as const;

export type LeaveTab = (typeof TABS)[number]["id"];

/** The second row of tabs on every leave page. */
export function LeaveTabs({ active, client }: { active: LeaveTab; client?: string }) {
  return (
    <nav className="mb-5 flex flex-wrap gap-2 text-sm" aria-label="Leave">
      {TABS.map((t) => <Link key={t.id} href={client && t.id !== "requests" && t.id !== "attendance" ? `${t.href}?client=${client}` : t.href} className={`btn btn-sm ${t.id === active ? "btn-primary" : ""}`} aria-current={t.id === active ? "page" : undefined}>{t.label}</Link>)}
    </nav>
  );
}
