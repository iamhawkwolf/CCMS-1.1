import type { Metadata } from "next";
import { db } from "@/lib/db";
import { requireClientUser } from "@/lib/auth/context";
import { getPrefs } from "@/lib/portal/service";
import { PrefsForm } from "@/components/prefs-form";
import { Card, PageHeader } from "@/components/ui";
import { prefsAction } from "../portal-actions";

export const metadata: Metadata = { title: "Notifications" };

const MUTABLE = [
  { key: "profile_review_reminder", label: "Reminders about candidate profiles waiting for review" },
  { key: "invoice_reminder", label: "Reminders before an invoice is due" },
  { key: "invoice_overdue", label: "Reminders about overdue invoices" },
];

export default async function PortalSettings() {
  const ctx = await requireClientUser();
  const prefs = await getPrefs(db, ctx.userId);
  return (
    <>
      <PageHeader eyebrow="Settings" title="How we contact you" back="/portal" />
      <Card><PrefsForm action={prefsAction} prefs={prefs} mutable={MUTABLE} /></Card>
    </>
  );
}
