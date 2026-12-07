import Link from "next/link";

export type ComplianceTab = "tracking" | "registrations" | "rules" | "coverage";

const TABS: Array<{ id: ComplianceTab; href: string; label: string }> = [
  { id: "tracking", href: "/app/compliance", label: "Filed on time" },
  { id: "registrations", href: "/app/compliance/registrations", label: "Licences and options" },
  { id: "rules", href: "/app/compliance/rules", label: "Rules" },
  { id: "coverage", href: "/app/compliance/coverage", label: "State coverage" },
];

/** The sub-menu on the Compliance screens. */
export function ComplianceTabs({ active }: { active: ComplianceTab }) {
  return (
    <nav className="tabs mb-5" aria-label="Compliance">
      {TABS.map((t) => <Link key={t.id} href={t.href} className="tab" aria-current={t.id === active ? "page" : undefined}>{t.label}</Link>)}
    </nav>
  );
}
