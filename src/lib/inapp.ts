import { STAGE_LABEL, type Stage } from "@/lib/requisition/stages";

export interface InAppView { title: string; body: string; href?: string }

const str = (v: unknown): string => (v == null ? "" : String(v));

/** Turns a queued IN_APP notification into text for the inbox. */
export function renderInApp(template: string, payload: unknown): InAppView {
  const p = (payload && typeof payload === "object" ? payload : {}) as Record<string, unknown>;
  const href = typeof p.href === "string" ? p.href : undefined;
  switch (template) {
    case "compliance_alert":
      return { title: `${str(p.title)} - ${str(p.when)}`, body: `${str(p.client)} · due ${str(p.dueDate)}`, href };
    case "profile_stage_changed":
    case "client_reviewed_profile": {
      const stage = STAGE_LABEL[p.stage as Stage] ?? str(p.stage);
      const who = template === "client_reviewed_profile" ? "Client reviewed a profile" : `${str(p.candidate)} moved`;
      return { title: `${who}: ${stage}`, body: [str(p.requisition), p.comment ? `"${str(p.comment)}"` : ""].filter(Boolean).join(" · "), href };
    }
    case "requisition_raised":
      return { title: `New requisition: ${str(p.title)}`, body: `${str(p.openings)} opening(s) raised in the client portal`, href };
    case "doc_request":
      return { title: `Documents needed for your joining at ${str(p.client)}`, body: `Please upload them with the secure link. It works until ${str(p.expires)}.`, href };
    case "doc_request_reminder":
      return { title: "Reminder: your joining documents", body: `${str(p.missing)} still to upload.`, href };
    case "welcome_day_one":
      return { title: `Welcome to ${str(p.client)}`, body: `Hello ${str(p.name)}. Your joining date is ${str(p.date)}. ${str(p.details)}`, href };
    case "leave_link":
      return { title: `${str(p.consultancy)}: ask for leave and see your balance`, body: `Use your private link. It works until ${str(p.expires)}.`, href };
    case "leave_decision":
      return { title: `Your ${str(p.type)} request was ${str(p.outcome)}`, body: [str(p.dates), str(p.note)].filter(Boolean).join(" · "), href };
    case "policy_ack":
      return { title: `Please read and confirm: ${str(p.title)}`, body: `${str(p.consultancy)} has shared it with you. The link works until ${str(p.expires)}.`, href };
    case "policy_ack_reminder":
      return { title: `Reminder: please read and confirm ${str(p.title)}`, body: `The link works until ${str(p.expires)}.`, href };
    case "task_assigned":
      return { title: `${str(p.by)} gave you a task: ${str(p.title)}`, body: `${str(p.client)} · due ${str(p.dueDate)}`, href };
    case "task_mention":
      return { title: `${str(p.by)} mentioned you on ${str(p.title)}`, body: str(p.snippet), href };
    case "monthly_report":
      return { title: str(p.title), body: str(p.body), href };
    case "hr_reminder":
      return { title: str(p.title), body: str(p.body), href };
    default:
      return { title: template.replace(/_/g, " "), body: "", href };
  }
}
