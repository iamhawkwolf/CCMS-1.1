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
    case "profile_pack":
      return { title: `${str(p.count)} candidate profile${Number(p.count) === 1 ? "" : "s"} for ${str(p.requisition)}`, body: `Shared by ${str(p.consultancy)}. Open the secure link to review them.`, href };
    case "requisition_assigned":
      return { title: `Assigned to you: ${str(p.title)}`, body: [str(p.client), p.by ? `by ${str(p.by)}` : ""].filter(Boolean).join(" · "), href };
    case "requisition_status_changed": {
      const what = ({ ON_HOLD: "put on hold", CANCELLED: "cancelled", OPEN: "reopened", CLOSED: "filled" } as Record<string, string>)[str(p.status)] ?? str(p.status);
      return { title: `${str(p.title)} was ${what}`, body: [p.by ? `by ${str(p.by)}` : "", p.reason ? `"${str(p.reason)}"` : ""].filter(Boolean).join(" · "), href };
    }
    case "requisition_alert":
      return { title: `${str(p.title)}: ${str(p.what)}`, body: [str(p.client), str(p.detail)].filter(Boolean).join(" · "), href };
    default:
      return { title: template.replace(/_/g, " "), body: "", href };
  }
}
