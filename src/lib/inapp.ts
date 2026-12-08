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
      const many = Number(p.count) > 1;
      const who = template === "client_reviewed_profile" ? (many ? `Client reviewed ${str(p.count)} profiles` : p.candidate ? `Client reviewed ${str(p.candidate)}` : "Client reviewed a profile") : `${str(p.candidate)} moved`;
      return { title: `${who}: ${stage}`, body: [str(p.requisition), p.reason ? str(p.reason) : "", p.comment ? `"${str(p.comment)}"` : ""].filter(Boolean).join(" · "), href };
    }
    case "requisition_raised":
      return { title: `New requisition: ${str(p.title)}`, body: `${str(p.openings)} opening(s) raised in the client portal`, href };
    case "client_commented":
      return { title: `Client comment on ${str(p.candidate)}`, body: [str(p.requisition), p.comment ? `"${str(p.comment)}"` : ""].filter(Boolean).join(" · "), href };
    case "review_escalation":
      return { title: `Waiting on ${str(p.client)}: ${str(p.count)} profile${Number(p.count) === 1 ? "" : "s"} for ${str(p.requisition)}`, body: `Not reviewed for ${str(p.days)} days. Two reminders have gone out already.`, href };
    case "interview_update":
      return { title: p.who ? `Interview with ${str(p.who)} for ${str(p.role)} ${str(p.message)}` : `Your interview for ${str(p.role)} ${str(p.message)}`, body: `From ${str(p.consultancy)}. Open the link for the details and to add it to your calendar.`, href };
    case "interview_slots_offered":
      return { title: `Times offered for ${str(p.candidate)}`, body: `${str(p.count)} time(s) for ${str(p.requisition)}. Send the booking link to the candidate.`, href };
    case "interview_booked":
      return { title: `${str(p.candidate)} booked an interview`, body: `${str(p.requisition)} · ${str(p.at)}`, href };
    case "interview_feedback":
      return { title: `Interview feedback on ${str(p.candidate)}: ${str(p.rating)}/5`, body: `${str(p.requisition)} · ${str(p.recommendation).toLowerCase()}`, href };
    case "offer_update":
      return { title: `Offer for ${str(p.candidate)} ${str(p.what)}`, body: str(p.requisition), href };
    case "offer_approval":
      return { title: `An offer for ${str(p.role)} needs your approval`, body: `Open the portal to review the offer for ${str(p.requisition)}.`, href };
    case "offer_sent":
      return { title: `Your offer for ${str(p.role)}`, body: `From ${str(p.consultancy)}. Please read it and answer by ${str(p.until)}.`, href };
    case "offer_expiring":
      return { title: `Your offer for ${str(p.role)} closes ${str(p.when)}`, body: `From ${str(p.consultancy)}. Open the link to accept or decline.`, href };
    case "joining_reminder":
      return { title: `Your joining date for ${str(p.role)}: ${str(p.when)}`, body: `From ${str(p.consultancy)}. Open the link for your offer and the details.`, href };
    case "profile_pack":
      return { title: `${str(p.count)} candidate profile${Number(p.count) === 1 ? "" : "s"} for ${str(p.requisition)}`, body: `Shared by ${str(p.consultancy)}. Open the secure link to review them.`, href };
    case "job_link":
      return { title: `A role that may suit you: ${str(p.role)}`, body: `From ${str(p.consultancy)}. Open the link to see the details and apply.`, href };
    case "job_application_received":
      return { title: `New application: ${str(p.candidate)}`, body: `${str(p.requisition)} · through the job link. The resume is waiting in your review queue.`, href };
    case "requisition_assigned":
      return { title: `Assigned to you: ${str(p.title)}`, body: [str(p.client), p.by ? `by ${str(p.by)}` : ""].filter(Boolean).join(" · "), href };
    case "requisition_status_changed": {
      const what = ({ ON_HOLD: "put on hold", CANCELLED: "cancelled", OPEN: "reopened", CLOSED: "filled" } as Record<string, string>)[str(p.status)] ?? str(p.status);
      return { title: `${str(p.title)} was ${what}`, body: [p.by ? `by ${str(p.by)}` : "", p.reason ? `"${str(p.reason)}"` : ""].filter(Boolean).join(" · "), href };
    }
    case "requisition_alert":
      return { title: `${str(p.title)}: ${str(p.what)}`, body: [str(p.client), str(p.detail)].filter(Boolean).join(" · "), href };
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
