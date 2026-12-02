import Link from "next/link";
import type { Ctx } from "@/lib/auth/context";
import { featuresFor } from "@/lib/features/server";
import type { FeatureKey } from "@/lib/features/registry";
import { Empty } from "@/components/ui";

export type PeopleTab = "employees" | "vault" | "onboarding" | "leave" | "exits" | "policies";

const TABS: Array<{ id: PeopleTab; href: string; label: string; feature: FeatureKey }> = [
  { id: "employees", href: "/app/employees", label: "Employees", feature: "staff_profiles" },
  { id: "onboarding", href: "/app/onboarding", label: "Onboarding", feature: "onboarding" },
  { id: "leave", href: "/app/leave", label: "Leave", feature: "leave" },
  { id: "exits", href: "/app/exits", label: "Exits", feature: "exit" },
  { id: "policies", href: "/app/policies", label: "Policies", feature: "policies" },
  { id: "vault", href: "/app/vault", label: "Document vault", feature: "document_vault" },
];

/** The sub-menu under "People": one tab for each HR module that is switched on for the account. */
export async function PeopleTabs({ ctx, active }: { ctx: Ctx; active: PeopleTab }) {
  const states = await featuresFor(ctx.consultancyId, ctx.plan);
  const on = new Set(states.filter((s) => s.enabled).map((s) => s.key));
  const tabs = TABS.filter((t) => on.has(t.feature));
  if (tabs.length < 2) return null;
  return (
    <nav className="tabs mb-5" aria-label="People">
      {tabs.map((t) => <Link key={t.id} href={t.href} className="tab" aria-current={t.id === active ? "page" : undefined}>{t.label}</Link>)}
    </nav>
  );
}

/** Shown in place of a page whose module is switched off or not in the plan. Data is kept. */
export function ModuleOff({ name }: { name: string }) {
  return <Empty title={`${name} is switched off`} hint="An admin can switch it on in Settings, if the plan includes it. Nothing has been deleted." />;
}
