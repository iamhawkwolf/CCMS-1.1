// The first-run checklist for a new account (T2.4). Pure: the dashboard gathers the facts, this decides the steps.
export interface SetupFacts {
  gstin: string | null;
  state: string | null;
  address: string | null;
  bankAccountNo: string | null;
  upiId: string | null;
  logoKey: string | null;
  clientCount: number;
  /** Staff other than the admin, plus open staff invitations. */
  teammates: number;
}

export interface SetupStep { key: string; label: string; hint: string; href: string; done: boolean }

export function setupSteps(f: SetupFacts): SetupStep[] {
  return [
    { key: "business", label: "Fill in your business details", hint: "GSTIN, state and address go on every invoice", href: "/app/settings/account", done: !!(f.gstin && f.state && f.address) },
    { key: "logo", label: "Upload your logo", hint: "Shown to clients on invoices, share links and the portal", href: "/app/settings/account#branding", done: !!f.logoKey },
    { key: "payment", label: "Add bank or UPI details", hint: "So invoices say where to pay", href: "/app/settings/account#payment", done: !!(f.bankAccountNo || f.upiId) },
    { key: "client", label: "Add your first client", hint: "Its compliance calendar is built from its registrations. Set its placement fee on its page too: fees are per client, there is no account-wide default", href: "/app/clients/new", done: f.clientCount > 0 },
    { key: "team", label: "Invite a teammate", hint: "A consultant to work on your clients", href: "/app/team", done: f.teammates > 0 },
  ];
}

export const setupProgress = (steps: SetupStep[]): { done: number; total: number; complete: boolean } => {
  const done = steps.filter((s) => s.done).length;
  return { done, total: steps.length, complete: done === steps.length };
};
