// The monthly branded report (T24), pure: periods, what the report holds, the text the PDF engine draws, recipients and when it is due.
import { formatRupees } from "@/lib/billing/gst";
import { esc } from "@/lib/invoicing/documents";
import { istDateKey } from "@/lib/time";

export const MIN_SEND_DAY = 2;
export const MAX_SEND_DAY = 28;
export const DEFAULT_SEND_DAY = 5;
export const MAX_NOTE = 1500;
export const MAX_RECIPIENTS = 10;

// ---- periods ----------------------------------------------------------------------------------------------------------

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export const isPeriod = (v: string): boolean => /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
export const monthLabel = (period: string): string => { const m = /^(\d{4})-(\d{2})$/.exec(period); return m ? `${MONTHS[Number(m[2]) - 1]} ${m[1]}` : period; };

/** The month before the one `now` falls in (in India): the month a report on the 5th is about. */
export function previousPeriod(now: Date): string {
  const [y, m] = istDateKey(now).split("-").map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

/** First day of the month, and the first day after it, as UTC midnight. */
export function periodBounds(period: string): { from: Date; to: Date } {
  const [y, m] = period.split("-").map(Number) as [number, number];
  return { from: new Date(Date.UTC(y, m - 1, 1)), to: new Date(Date.UTC(y, m, 1)) };
}

/** The most recent months, newest first, that a report can be made for: from the previous month back `n`. */
export function recentPeriods(now: Date, n = 12): string[] {
  const out: string[] = [];
  let p = previousPeriod(now);
  for (let i = 0; i < n; i++) {
    out.push(p);
    const [y, m] = p.split("-").map(Number) as [number, number];
    p = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
  }
  return out;
}

// ---- when ------------------------------------------------------------------------------------------------------------------

export interface PlanLike { enabled: boolean; sendDay: number; lastPeriod: string | null }

/** What the scheduled job should do for a plan today: make the draft (from the 1st), send it (from the send day), or nothing. */
export function dueStep(plan: PlanLike, now: Date): { period: string; step: "draft" | "send" } | null {
  if (!plan.enabled) return null;
  const period = previousPeriod(now);
  if (plan.lastPeriod && plan.lastPeriod >= period) return null;
  const day = Number(istDateKey(now).slice(8, 10));
  return { period, step: day >= plan.sendDay ? "send" : "draft" };
}

// ---- recipients and settings -------------------------------------------------------------------------------------------

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/;

/** Splits what was typed into addresses, drops repeats, and says which entries are not valid. */
export function parseEmails(raw: string): { ok: string[]; bad: string[] } {
  const seen = new Set<string>(), ok: string[] = [], bad: string[] = [];
  for (const part of raw.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean)) {
    const e = part.toLowerCase();
    if (!EMAIL.test(e)) { bad.push(part); continue; }
    if (!seen.has(e)) { seen.add(e); ok.push(e); }
  }
  return { ok, bad };
}

export function checkPlan(i: { sendDay: number; emails: string[]; whatsapp: string[]; enabled: boolean; badEmails: string[]; badPhones: string[] }): string | null {
  if (!Number.isInteger(i.sendDay) || i.sendDay < MIN_SEND_DAY || i.sendDay > MAX_SEND_DAY) return `Pick a day between ${MIN_SEND_DAY} and ${MAX_SEND_DAY}: the numbers for the month are only complete after it ends`;
  if (i.badEmails.length) return `These are not email addresses: ${i.badEmails.slice(0, 3).join(", ")}`;
  if (i.badPhones.length) return `These are not phone numbers: ${i.badPhones.slice(0, 3).join(", ")}`;
  if (i.emails.length + i.whatsapp.length > MAX_RECIPIENTS) return `At most ${MAX_RECIPIENTS} recipients`;
  if (i.enabled && i.emails.length === 0 && i.whatsapp.length === 0) return "Add at least one email address or WhatsApp number, or the report would only be kept in the portal";
  return null;
}

export const checkNote = (note: string): string | null => (note.length > MAX_NOTE ? `Keep the note under ${MAX_NOTE} characters` : null);
export const cleanNote = (note: string): string => note.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ").replace(/\r\n?/g, "\n").trim();

// ---- what the report holds ------------------------------------------------------------------------------------------------------

export interface FilingItem { title: string; dueOn: string; outcome: "on_time" | "late" | "overdue" | "open"; daysLate: number }

export interface ReportData {
  period: string;
  clientName: string;
  generatedAt: string;
  compliance: null | { onTime: number; late: number; overdue: number; open: number; ratePct: number | null; late_items: FilingItem[] };
  hiring: null | { raised: number; openNow: number; submitted: number; pendingReview: number; placed: number; placements: Array<{ name: string; role: string; on: string }> };
  billing: null | { issuedCount: number; issuedTotalPaise: number; paidInMonthPaise: number; outstandingPaise: number; overduePaise: number; overdueCount: number; invoices: Array<{ number: string; totalPaise: number; status: string; dueOn: string }> };
  people: null | { headcount: number; joiners: number; leavers: number };
  /** Things still waiting, in plain words. */
  pending: string[];
}

export const emptyReport = (period: string, clientName: string, now: Date): ReportData => ({ period, clientName, generatedAt: now.toISOString(), compliance: null, hiring: null, billing: null, people: null, pending: [] });

export const hasAnything = (d: ReportData): boolean => !!(d.compliance || d.hiring || d.billing || d.people);

/** Data read back from the database, kept honest: anything missing becomes an empty report rather than an error. */
export function readData(raw: unknown, period: string, clientName: string): ReportData {
  const base = emptyReport(period, clientName, new Date(0));
  if (!raw || typeof raw !== "object") return base;
  return { ...base, ...(raw as Partial<ReportData>), period, clientName };
}

const dayText = (iso: string): string => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** The report as text in the PDF markup. The note comes first because it is the part the consultant writes. */
export function reportText(d: ReportData, note: string | null): string {
  const out: string[] = [];
  out.push(`>> **${esc(monthLabel(d.period))}**\n\n>> Prepared for ${esc(d.clientName)}`);
  if (note?.trim()) out.push("## Summary", esc(note).replace(/ {2,}/g, " "));
  if (d.compliance) {
    const c = d.compliance;
    out.push("## Compliance", c.onTime + c.late + c.overdue === 0 && c.open === 0 ? "No filings fell due this month." : `${plural(c.onTime, "filing")} made on time, ${c.late} late, ${c.overdue} not yet filed and overdue${c.open ? `, ${c.open} not due yet` : ""}. On-time rate: **${c.ratePct === null ? "not yet known" : `${c.ratePct}%`}**.`);
    if (c.late_items.length) out.push(["| Filing | Due | Result |", "|---|---|---|", ...c.late_items.slice(0, 12).map((f) => `| ${esc(f.title)} | ${dayText(f.dueOn)} | ${f.outcome === "overdue" ? `Overdue by ${plural(f.daysLate, "day")}` : `Filed ${plural(f.daysLate, "day")} late`} |`)].join("\n"));
  }
  if (d.hiring) {
    const h = d.hiring;
    out.push("## Hiring", `${plural(h.raised, "requisition")} raised this month; ${h.openNow} open now. ${plural(h.submitted, "profile")} submitted, ${h.placed} joined. ${h.pendingReview ? `**${plural(h.pendingReview, "profile")} waiting for your review.**` : "Nothing is waiting for your review."}`);
    if (h.placements.length) out.push(["| Joined | Role | Date |", "|---|---|---|", ...h.placements.slice(0, 15).map((p) => `| ${esc(p.name)} | ${esc(p.role)} | ${dayText(p.on)} |`)].join("\n"));
  }
  if (d.billing) {
    const b = d.billing;
    out.push("## Invoices", `${plural(b.issuedCount, "invoice")} issued this month, ${formatRupees(b.issuedTotalPaise)} including GST. Received this month: ${formatRupees(b.paidInMonthPaise)}. **Outstanding now: ${formatRupees(b.outstandingPaise)}**${b.overdueCount ? `, of which ${formatRupees(b.overduePaise)} (${plural(b.overdueCount, "invoice")}) is overdue` : ""}.`);
    if (b.invoices.length) out.push(["| Invoice | Total | Due | Status |", "|---|---|---|---|", ...b.invoices.slice(0, 15).map((i) => `| ${esc(i.number)} | ${formatRupees(i.totalPaise)} | ${dayText(i.dueOn)} | ${esc(i.status.replace("_", " ").toLowerCase())} |`)].join("\n"));
  }
  if (d.people) out.push("## People", `${plural(d.people.headcount, "employee")} on the books at the end of the month. ${plural(d.people.joiners, "joiner")}, ${plural(d.people.leavers, "leaver")}.`);
  if (d.pending.length) out.push("## Needs your attention", d.pending.map((p) => `- ${esc(p)}`).join("\n"));
  if (!hasAnything(d)) out.push("Nothing to report for this month.");
  out.push("---", "This report is computed from your records on the day it was prepared.");
  return out.join("\n\n");
}

export const reportFileName = (clientName: string, period: string): string => `Monthly report ${period} ${clientName}`.replace(/[^\w\- ]+/g, "").replace(/\s+/g, " ").trim().replace(/ /g, "-") + ".pdf";

/** The short text of the email and the in-app notice. */
export const noticeBody = (clientName: string, period: string): string => `The ${monthLabel(period)} report for ${clientName} is ready. Open it to read or download the PDF.`;
