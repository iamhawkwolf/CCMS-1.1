// Single source of truth for every switchable feature.
// The plan decides which features exist for an account; the admin then toggles them
// at account level and can override per client.

export type PlanName = "STARTER" | "GROWTH" | "PRO";

export const PLAN_ORDER: PlanName[] = ["STARTER", "GROWTH", "PRO"];

export type FeatureKey =
  | "requisition_tracker"
  | "blind_mode"
  | "sheet_watermark"
  | "jd_watermark"
  | "number_masking"
  | "client_portal"
  | "portal_uploads"
  | "portal_approvals"
  | "compliance_calendar"
  | "whatsapp_reminders"
  | "invoicing"
  | "time_tracking"
  | "analytics"
  | "staff_profiles"
  | "document_vault"
  | "onboarding"
  | "leave"
  | "exit"
  | "policies"
  | "job_links";

export interface FeatureDef {
  key: FeatureKey;
  label: string;
  description: string;
  /** Lowest plan that includes this feature. */
  minPlan: PlanName;
  /** Value used when neither account nor client has chosen. */
  defaultOn: boolean;
  /** Sub-setting: this feature only works while the parent is on. */
  parent?: FeatureKey;
}

export const FEATURES: readonly FeatureDef[] = [
  {
    key: "requisition_tracker",
    label: "Requisition and profile tracker",
    description: "Clients raise requisitions and review candidate profiles in one list.",
    minPlan: "STARTER",
    defaultOn: true,
  },
  {
    key: "jd_watermark",
    label: "JD watermark",
    description: "Stamp the consultant's name and logo on every shared JD.",
    minPlan: "STARTER",
    defaultOn: true,
    parent: "requisition_tracker",
  },
  {
    key: "number_masking",
    label: "Number and email masking",
    description: "Detect and mask phone numbers and emails in JDs before sharing.",
    minPlan: "STARTER",
    defaultOn: true,
    parent: "requisition_tracker",
  },
  {
    key: "blind_mode",
    label: "Blind profiles",
    description: "Show candidates to this client by initials only, with employer names hidden. Contact details are always hidden.",
    minPlan: "STARTER",
    defaultOn: false,
    parent: "requisition_tracker",
  },
  {
    key: "sheet_watermark",
    label: "Profile sheet watermark",
    description: "Print the consultancy's name across every shared profile sheet. Independent of masking.",
    minPlan: "STARTER",
    defaultOn: true,
    parent: "requisition_tracker",
  },
  {
    key: "client_portal",
    label: "Client portal",
    description: "Client users log in to raise requisitions and review profiles.",
    minPlan: "STARTER",
    defaultOn: true,
  },
  {
    key: "portal_uploads",
    label: "Client file uploads",
    description: "Client users send attendance sheets and joining forms to you from the portal.",
    minPlan: "STARTER",
    defaultOn: true,
    parent: "client_portal",
  },
  {
    key: "portal_approvals",
    label: "Client approvals",
    description: "Ask client users to approve offers, attendance and invoices, or request changes, with comments.",
    minPlan: "STARTER",
    defaultOn: true,
    parent: "client_portal",
  },
  {
    key: "compliance_calendar",
    label: "Compliance calendar",
    description: "Auto-generated PF, ESI, PT, TDS and LWF due dates with alerts.",
    minPlan: "STARTER",
    defaultOn: true,
  },
  {
    key: "whatsapp_reminders",
    label: "WhatsApp reminders",
    description: "Send reminders and requests to clients on WhatsApp.",
    minPlan: "STARTER",
    defaultOn: true,
  },
  {
    key: "invoicing",
    label: "Invoicing and billing",
    description: "GST invoices, payment links and automatic reminders.",
    minPlan: "STARTER",
    defaultOn: true,
  },
  {
    key: "time_tracking",
    label: "Time tracking",
    description: "Timers on tasks, linked to project budgets and hourly billing.",
    minPlan: "GROWTH",
    defaultOn: true,
  },
  {
    key: "analytics",
    label: "Analytics and monthly reports",
    description: "Per-client HR reports and the consultant business view.",
    minPlan: "PRO",
    defaultOn: true,
  },
  {
    key: "staff_profiles",
    label: "Staff profiles",
    description: "Each client's employees: details, job history, IDs (encrypted) and reminders for birthdays and probation.",
    minPlan: "STARTER",
    defaultOn: true,
  },
  {
    key: "document_vault",
    label: "Document vault",
    description: "Contracts, policies, ID proofs and statutory papers per client and employee, with versions, expiring links and expiry reminders.",
    minPlan: "STARTER",
    defaultOn: true,
  },
  {
    key: "onboarding",
    label: "Onboarding",
    description: "From a joined candidate to a staff record: joining checklist, a link for new joiners to upload their papers, background checks and a welcome message.",
    minPlan: "STARTER",
    defaultOn: true,
    parent: "staff_profiles",
  },
  {
    key: "leave",
    label: "Leave and holidays",
    description: "Holiday calendar, leave types and balances, requests by employee link or entered by HR, a team calendar and monthly summary.",
    minPlan: "STARTER",
    defaultOn: true,
    parent: "staff_profiles",
  },
  {
    key: "exit",
    label: "Exit and full and final",
    description: "Log a resignation or termination, track handover and assets, an exit interview, a full and final worksheet, relieving and experience letters, and attrition numbers.",
    minPlan: "STARTER",
    defaultOn: true,
    parent: "staff_profiles",
  },
  {
    key: "policies",
    label: "Policies and handbook",
    description: "Make a client's HR policies from starter templates as PDFs with versions, gather them into a handbook, send them to employees to acknowledge, and keep POSH committee and annual report records.",
    minPlan: "STARTER",
    defaultOn: true,
    parent: "staff_profiles",
  },
  {
    key: "job_links",
    label: "Job links",
    description: "Send candidates a public job page with an Apply button. Applications go to your review queue, never straight to the client.",
    minPlan: "STARTER",
    defaultOn: true,
    parent: "requisition_tracker",
  },
];

export const FEATURE_KEYS = FEATURES.map((f) => f.key);

export function getFeature(key: string): FeatureDef | undefined {
  return FEATURES.find((f) => f.key === key);
}

export function planIncludes(plan: PlanName, minPlan: PlanName): boolean {
  return PLAN_ORDER.indexOf(plan) >= PLAN_ORDER.indexOf(minPlan);
}

export interface PlanLimits {
  maxClients: number | null; // null = unlimited
  maxTeamMembers: number | null;
  priceRupeesPerMonth: number;
}

export const PLAN_LIMITS: Record<PlanName, PlanLimits> = {
  STARTER: { maxClients: 5, maxTeamMembers: 1, priceRupeesPerMonth: 999 },
  GROWTH: { maxClients: 25, maxTeamMembers: 3, priceRupeesPerMonth: 2499 },
  PRO: { maxClients: null, maxTeamMembers: null, priceRupeesPerMonth: 4999 },
};
