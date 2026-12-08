import Link from "next/link";

export type InvoicesTab = "list" | "plans" | "ageing";

const TABS: Array<{ id: InvoicesTab; href: string; label: string }> = [
  { id: "list", href: "/app/invoices", label: "Invoices" },
  { id: "plans", href: "/app/invoices/plans", label: "Fee plans" },
  { id: "ageing", href: "/app/invoices/ageing", label: "Ageing" },
];

/** The sub-menu on the billing screens. */
export function InvoicesTabs({ active }: { active: InvoicesTab }) {
  return (
    <nav className="tabs mb-5" aria-label="Billing">
      {TABS.map((t) => <Link key={t.id} href={t.href} className="tab" aria-current={t.id === active ? "page" : undefined}>{t.label}</Link>)}
    </nav>
  );
}
