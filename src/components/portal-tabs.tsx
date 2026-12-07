import Link from "next/link";

export type PortalTab = "approvals" | "uploads";

/** The sub-menu on the staff side of the client portal. */
export function PortalTabs({ active, unseen = 0 }: { active: PortalTab; unseen?: number }) {
  return (
    <nav className="tabs mb-5" aria-label="Client portal">
      <Link href="/app/portal" className="tab" aria-current={active === "approvals" ? "page" : undefined}>Approvals</Link>
      <Link href="/app/portal/uploads" className="tab" aria-current={active === "uploads" ? "page" : undefined}>Files from clients{unseen > 0 ? ` (${unseen})` : ""}</Link>
    </nav>
  );
}
