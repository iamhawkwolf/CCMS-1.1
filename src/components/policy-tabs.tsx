import Link from "next/link";

const TABS = [
  { id: "policies", href: "/app/policies", label: "Policies" },
  { id: "handbooks", href: "/app/policies/handbooks", label: "Handbooks" },
  { id: "posh", href: "/app/policies/posh", label: "POSH" },
] as const;

export type PolicyTab = (typeof TABS)[number]["id"];

/** The second row of tabs on every policy page. */
export function PolicyTabs({ active }: { active: PolicyTab }) {
  return (
    <nav className="mb-5 flex flex-wrap gap-2 text-sm" aria-label="Policies">
      {TABS.map((t) => <Link key={t.id} href={t.href} className={`btn btn-sm ${t.id === active ? "btn-primary" : ""}`} aria-current={t.id === active ? "page" : undefined}>{t.label}</Link>)}
    </nav>
  );
}
