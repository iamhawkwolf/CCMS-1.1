// T5.5: one history for a requisition, merging what happened to the requisition itself with each profile's stage changes.
import type { ProfileStage, RequisitionEventKind } from "@prisma/client";
import { SOURCE_LABEL } from "./rules";
import { reasonLabel } from "./review";
import { STAGE_LABEL } from "./stages";

export interface ReqEventRow { id: string; kind: RequisitionEventKind; actorId: string | null; reason: string | null; data: unknown; at: Date }
export interface ProfileEventRow { id: string; profileName: string; fromStage: ProfileStage | null; toStage: ProfileStage; comment: string | null; reason?: string | null; actorId: string | null; at: Date }
export interface Person { name: string; isClient: boolean }

export interface TimelineItem {
  id: string;
  at: Date;
  /** "Meera Iyer", "Acme user Ravi (client)", or "System" when nobody did it (for example, filled automatically). */
  who: string;
  what: string;
  /** Free text the person gave: a reason or a comment. */
  note: string | null;
  tone: "blue" | "green" | "red" | "dim";
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const s = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));

export function describeEvent(e: ReqEventRow): { what: string; tone: TimelineItem["tone"] } {
  const d = obj(e.data);
  switch (e.kind) {
    case "CREATED": {
      const src = SOURCE_LABEL[d.source as keyof typeof SOURCE_LABEL] ?? s(d.source);
      return { what: d.duplicatedFrom ? `Created as a copy of "${s(d.duplicatedFrom)}"` : `Requisition logged${src ? ` (${src.toLowerCase()})` : ""}`, tone: "blue" };
    }
    case "UPDATED": {
      const fields = Array.isArray(d.fields) ? d.fields.map(s).filter(Boolean) : [];
      return { what: fields.length ? `Changed ${fields.join(", ")}` : "Details updated", tone: "dim" };
    }
    case "ASSIGNED": {
      const to = s(d.to);
      const from = s(d.from);
      if (!to) return { what: from ? `Removed ${from} as recruiter` : "Recruiter cleared", tone: "dim" };
      return { what: from ? `Recruiter changed from ${from} to ${to}` : `Assigned to ${to}`, tone: "blue" };
    }
    case "HELD":
      return { what: "Put on hold", tone: "dim" };
    case "CANCELLED":
      return { what: "Cancelled", tone: "red" };
    case "REOPENED":
      return { what: d.from === "ON_HOLD" ? "Resumed" : "Reopened", tone: "blue" };
    case "CLOSED":
      return { what: "Filled: every opening has a joined candidate, so it closed", tone: "green" };
    case "DUPLICATED":
      return { what: `Copied to a new requisition${d.newTitle ? ` ("${s(d.newTitle)}")` : ""}`, tone: "dim" };
    default:
      return { what: "Updated", tone: "dim" };
  }
}

function describeProfileEvent(e: ProfileEventRow): { what: string; tone: TimelineItem["tone"] } {
  if (e.fromStage === null) return { what: `${e.profileName}: profile submitted`, tone: "blue" };
  const tone = e.toStage === "JOINED" ? "green" : e.toStage === "REJECTED" ? "red" : "blue";
  return { what: `${e.profileName}: ${STAGE_LABEL[e.fromStage]} to ${STAGE_LABEL[e.toStage]}`, tone };
}

function whoIs(actorId: string | null, people: Map<string, Person>): string {
  if (!actorId) return "System";
  if (actorId.startsWith("link:")) return "Client (shared link)";
  const p = people.get(actorId);
  if (!p) return "Someone who has since left";
  return p.isClient ? `${p.name} (client)` : p.name;
}

/** Newest first. Ties keep a stable order (requisition changes before profile changes) so the page does not jump around. */
export function buildTimeline(reqEvents: ReqEventRow[], profileEvents: ProfileEventRow[], people: Map<string, Person>): TimelineItem[] {
  const items: Array<TimelineItem & { rank: number }> = [
    ...reqEvents.map((e) => ({ id: `r-${e.id}`, at: e.at, who: whoIs(e.actorId, people), ...describeEvent(e), note: e.reason, rank: 0 })),
    ...profileEvents.map((e) => ({ id: `p-${e.id}`, at: e.at, who: whoIs(e.actorId, people), ...describeProfileEvent(e), note: [reasonLabel(e.reason), e.comment && e.comment !== "Profile submitted" ? e.comment : null].filter(Boolean).join(": ") || null, rank: 1 })),
  ];
  return items.sort((a, b) => b.at.getTime() - a.at.getTime() || a.rank - b.rank || a.id.localeCompare(b.id)).map(({ rank: _r, ...rest }) => rest);
}

