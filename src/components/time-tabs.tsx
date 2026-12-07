import Link from "next/link";

export type TimeTab = "timesheet" | "report";

const TABS: Array<{ id: TimeTab; href: string; label: string }> = [
  { id: "timesheet", href: "/app/time", label: "Timesheet" },
  { id: "report", href: "/app/time/report", label: "By client" },
];

/** The sub-menu on the Time screens. */
export function TimeTabs({ active }: { active: TimeTab }) {
  return (
    <nav className="tabs mb-5" aria-label="Time">
      {TABS.map((t) => <Link key={t.id} href={t.href} className="tab" aria-current={t.id === active ? "page" : undefined}>{t.label}</Link>)}
    </nav>
  );
}
