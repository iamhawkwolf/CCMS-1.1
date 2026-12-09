import { db } from "@/lib/db";
import { consultancyPaused, pausedResponse } from "@/lib/owner/paused";
import { verifyToken } from "@/lib/auth/tokens";
import { buildIcs } from "@/lib/interview/ics";
import { MODE_LABEL, type Mode } from "@/lib/interview/rules";
import { emailBaseUrl } from "@/lib/email/base-url";

// A calendar file for one interview, opened through the same signed link the candidate and the panel were sent.
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const id = verifyToken("booking", token);
  const i = id ? await db.interview.findUnique({ where: { id }, include: { profile: { select: { requisition: { select: { title: true, consultancy: { select: { id: true, name: true } } } } } } } }) : null;
  if (!i || !i.scheduledAt) return new Response("Not found", { status: 404 });
  if (await consultancyPaused(i.profile.requisition.consultancy.id)) return pausedResponse();
  const base = await emailBaseUrl();
  const cancelled = i.status === "CANCELLED";
  const title = i.profile.requisition.title;
  const body = buildIcs({
    uid: i.id,
    start: i.scheduledAt,
    durationMins: i.durationMins,
    summary: `Interview: ${title}`,
    description: [`${i.profile.requisition.consultancy.name} · round ${i.round}${i.roundName ? ` (${i.roundName})` : ""}`, i.mode ? MODE_LABEL[i.mode as Mode] : null, i.meetingLink && !cancelled ? `Join: ${i.meetingLink}` : null].filter(Boolean).join("\n"),
    location: i.mode === "VIDEO" ? i.meetingLink : i.location,
    url: base ? `${base}/i/${token}` : null,
    cancelled,
    sequence: i.rescheduleCount,
    organizerName: i.profile.requisition.consultancy.name,
  });
  return new Response(body, { headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": 'attachment; filename="interview.ics"', "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
}
