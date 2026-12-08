// WhatsApp only lets a business start a conversation with a pre-approved template.
// This file is the single list of templates the product sends. Each one must be submitted to Meta
// (WhatsApp Manager, Message templates, category Utility) with EXACTLY this name, language and body
// before real sending works. Run `npm run templates:print` for a copy-paste list.
// Changing a body or parameter order here without re-approval in Meta makes sends fail.

export const TEMPLATE_LANGUAGE = "en";

export interface TemplateDef {
  /** Name registered with Meta. */
  metaName: string;
  /** Body text with {{1}}, {{2}} placeholders, in the order of `params`. */
  body: string;
  /** Payload keys, in placeholder order, each with a sample value (Meta asks for samples on submission). */
  params: ReadonlyArray<{ key: string; example: string }>;
}

export const TEMPLATES = {
  new_profile_submitted: {
    metaName: "ccms_new_profile_submitted",
    body: "Hello from {{1}}: a new candidate profile, {{2}}, has been submitted for your {{3}} requisition. Please review it in your client portal.",
    params: [
      { key: "consultancy", example: "Acme HR Advisors" },
      { key: "candidate", example: "Priya Nair" },
      { key: "requisition", example: "Senior Accountant" },
    ],
  },
  profile_review_reminder: {
    metaName: "ccms_profile_review_reminder",
    body: "Reminder from {{1}}: {{2}} candidate profile(s) for {{3}} are waiting for your review. Please shortlist or reject them in your client portal.",
    params: [
      { key: "consultancy", example: "Acme HR Advisors" },
      { key: "count", example: "3" },
      { key: "requisition", example: "Senior Accountant" },
    ],
  },
  invoice_reminder: {
    metaName: "ccms_invoice_reminder",
    body: "Hello from {{1}}: invoice {{2}} for {{3}} is due on {{4}}. Please arrange payment at your earliest convenience.",
    params: [
      { key: "consultancy", example: "Acme HR Advisors" },
      { key: "invoice", example: "INV/2026-27/0012" },
      { key: "amount", example: "₹29,500.00" },
      { key: "dueDate", example: "30 Nov 2026" },
    ],
  },
  invoice_overdue: {
    metaName: "ccms_invoice_overdue",
    body: "Hello from {{1}}: invoice {{2}} for {{3}} was due on {{4}} and is now overdue. Please arrange payment or reply to this message if you have already paid.",
    params: [
      { key: "consultancy", example: "Acme HR Advisors" },
      { key: "invoice", example: "INV/2026-27/0012" },
      { key: "amount", example: "₹29,500.00" },
      { key: "dueDate", example: "30 Nov 2026" },
    ],
  },
  profile_pack_shared: {
    metaName: "ccms_profile_pack_shared",
    body: "Hello from {{1}}: {{2}} candidate profile(s) for your {{3}} requisition are ready. Open them securely here: {{4}} Thank you.",
    params: [
      { key: "consultancy", example: "Acme HR Advisors" },
      { key: "count", example: "3" },
      { key: "requisition", example: "Senior Accountant" },
      { key: "link", example: "https://app.example.com/p/abc123" },
    ],
  },
  job_link_shared: {
    metaName: "ccms_job_link_shared",
    body: "Hello from {{1}}: we have a role that may suit you, {{2}}. See the details and apply here: {{3}} Thank you.",
    params: [
      { key: "consultancy", example: "Acme HR Advisors" },
      { key: "role", example: "Senior Accountant" },
      { key: "link", example: "https://app.example.com/j/abc123" },
    ],
  },
  client_action: {
    metaName: "ccms_client_action",
    body: "Update from {{1}}: {{2}} has {{3}} {{4}} candidate(s) for {{5}}. Open the app for details.",
    params: [
      { key: "consultancy", example: "Acme HR Advisors" },
      { key: "client", example: "Acme Textiles" },
      { key: "action", example: "shortlisted" },
      { key: "count", example: "2" },
      { key: "requisition", example: "Senior Accountant" },
    ],
  },
  interview_update: {
    metaName: "ccms_interview_update",
    body: "Update from {{1}}: your interview for {{2}} {{3}}. Details and calendar link: {{4}} Thank you.",
    params: [
      { key: "consultancy", example: "Acme HR Advisors" },
      { key: "role", example: "Senior Accountant" },
      { key: "message", example: "is on Sat, 12 Dec 2026, 3:30 pm" },
      { key: "link", example: "https://app.example.com/i/abc123" },
    ],
  },
  offer_sent: {
    metaName: "ccms_offer_sent",
    body: "Hello from {{1}}: your offer for {{2}} is ready. Please read it and answer by {{3}}: {{4}} Thank you.",
    params: [
      { key: "consultancy", example: "Acme HR Advisors" },
      { key: "role", example: "Senior Accountant" },
      { key: "until", example: "20 Dec 2026" },
      { key: "link", example: "https://app.example.com/o/abc123" },
    ],
  },
  doc_request: {
    metaName: "ccms_doc_request",
    body: "Hello from {{1}}: {{2}}, please upload the documents {{3}} needs for your joining using this secure link: {{4}} The link works until {{5}}.",
    params: [
      { key: "consultancy", example: "Acme HR Advisors" },
      { key: "name", example: "Priya" },
      { key: "client", example: "Acme Textiles" },
      { key: "link", example: "https://app.example.in/u/abc123" },
      { key: "expires", example: "28 Dec 2026" },
    ],
  },
  doc_request_reminder: {
    metaName: "ccms_doc_request_reminder",
    body: "Reminder from {{1}}: {{2}}, we are still waiting for {{3}} of your joining documents. You can upload them here: {{4}} Thank you.",
    params: [
      { key: "consultancy", example: "Acme HR Advisors" },
      { key: "name", example: "Priya" },
      { key: "missing", example: "2 documents" },
      { key: "link", example: "https://app.example.in/u/abc123" },
    ],
  },
  welcome_day_one: {
    metaName: "ccms_welcome_day_one",
    body: "Hello {{1}}, welcome to {{2}}! Your joining date is {{3}}. Day one details: {{4}} We are glad to have you on board.",
    params: [
      { key: "name", example: "Priya" },
      { key: "client", example: "Acme Textiles" },
      { key: "date", example: "04 Jan 2027" },
      { key: "details", example: "Report to the front desk at 9:30 am with your original ID." },
    ],
  },
  leave_link: {
    metaName: "ccms_leave_link",
    body: "Hello {{1}}, {{2}} has set up a private link for you to ask for leave and see your balance: {{3}} It works until {{4}}.",
    params: [
      { key: "name", example: "Priya" },
      { key: "consultancy", example: "Acme HR Advisors" },
      { key: "link", example: "https://app.example.in/l/abc123" },
      { key: "expires", example: "28 Feb 2027" },
    ],
  },
  leave_decision: {
    metaName: "ccms_leave_decision",
    body: "Hello {{1}}, your {{2}} request for {{3}} was {{4}}. Contact your HR team if you have questions.",
    params: [
      { key: "name", example: "Priya" },
      { key: "type", example: "Casual leave" },
      { key: "dates", example: "12 Jan 2027" },
      { key: "outcome", example: "approved" },
    ],
  },
  policy_ack: {
    metaName: "ccms_policy_ack",
    body: "Hello {{1}}, {{2}} has shared \"{{3}}\" with you. Please read it and confirm here: {{4}} The link works until {{5}}.",
    params: [
      { key: "name", example: "Priya" },
      { key: "consultancy", example: "Acme HR Advisors" },
      { key: "title", example: "Leave Policy, version 2" },
      { key: "link", example: "https://app.example.in/ack/abc123" },
      { key: "expires", example: "28 Feb 2027" },
    ],
  },
  policy_ack_reminder: {
    metaName: "ccms_policy_ack_reminder",
    body: "Hello {{1}}, a reminder to read and confirm \"{{2}}\": {{3}} The link works until {{4}}.",
    params: [
      { key: "name", example: "Priya" },
      { key: "title", example: "Leave Policy, version 2" },
      { key: "link", example: "https://app.example.in/ack/abc123" },
      { key: "expires", example: "28 Feb 2027" },
    ],
  },
  compliance_alert: {
    metaName: "ccms_compliance_alert",
    body: "Reminder from {{1}}: {{2}} for {{3}} is due on {{4}} ({{5}}).",
    params: [
      { key: "consultancy", example: "Acme HR Advisors" },
      { key: "title", example: "PF contribution and ECR" },
      { key: "client", example: "Acme Textiles" },
      { key: "dueDate", example: "15 Nov 2026" },
      { key: "when", example: "in 3 days" },
    ],
  },
  monthly_report: {
    metaName: "ccms_monthly_report",
    body: "Hello from {{1}}: the {{2}} report for {{3}} is ready. You can read and download it here: {{4}} Thank you.",
    params: [
      { key: "consultancy", example: "Acme HR Advisors" },
      { key: "month", example: "November 2026" },
      { key: "client", example: "Acme Textiles" },
      { key: "link", example: "https://app.example.in/r/abc123" },
    ],
  },
} as const satisfies Record<string, TemplateDef>;

export type TemplateKey = keyof typeof TEMPLATES;

export const isTemplateKey = (k: string): k is TemplateKey => Object.prototype.hasOwnProperty.call(TEMPLATES, k);

export class TemplateError extends Error {}

/** Meta rejects params with newlines, tabs, 5+ spaces in a row, or empty text. */
export function sanitizeParam(v: unknown): string {
  const s = String(v ?? "").replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim().slice(0, 1024);
  return s === "" ? "-" : s;
}

/** Ordered, sanitised parameter list for a template. Throws if the payload is missing a key. */
export function buildTemplateParams(template: string, payload: unknown): string[] {
  if (!isTemplateKey(template)) throw new TemplateError(`Unknown WhatsApp template "${template}"`);
  const obj = (payload && typeof payload === "object" ? payload : {}) as Record<string, unknown>;
  const def: TemplateDef = TEMPLATES[template];
  return def.params.map((p) => {
    if (obj[p.key] === undefined || obj[p.key] === null) throw new TemplateError(`Template "${template}" needs "${p.key}"`);
    return sanitizeParam(obj[p.key]);
  });
}

/** What the recipient will read. Used by the console provider and for previews. */
export function renderTemplateText(template: string, payload: unknown): string {
  const params = buildTemplateParams(template, payload);
  return (TEMPLATES[template as TemplateKey] as TemplateDef).body.replace(/\{\{(\d+)\}\}/g, (_, n: string) => params[Number(n) - 1] ?? "");
}
