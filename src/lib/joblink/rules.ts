// T40: public job links. Pure rules only (no database), so they are easy to test: the link's state, which parts of a job a link
// shows, and how the public job is built. The page is built from an ALLOW-LIST of fields, like the client's profile sheet: a field
// added to the requisition later cannot leak onto a public page. Contact details are always masked, and the client's name is
// withheld unless the consultant chose to show it, because a consultancy protects its clients.
import { maskContactDetails } from "@/lib/jd/mask";

export const MAX_EXPIRY_DAYS = 180;

export type LinkState = "live" | "expired" | "off";

/** "off" wins over "expired": a link that was turned off stays off, whatever its date says. */
export function linkState(l: { revokedAt: Date | null; expiresAt: Date | null }, now = new Date()): LinkState {
  if (l.revokedAt) return "off";
  if (l.expiresAt && l.expiresAt.getTime() <= now.getTime()) return "expired";
  return "live";
}

/** Blank, zero or nonsense means "no expiry". Anything else is clamped to 1 to 180 whole days. */
export function expiryFromDays(days: unknown, now = new Date()): Date | null {
  const n = typeof days === "number" ? days : typeof days === "string" && days.trim() !== "" ? Number(days) : 0;
  if (!Number.isFinite(n) || n < 1) return null;
  return new Date(now.getTime() + Math.min(Math.floor(n), MAX_EXPIRY_DAYS) * 86_400_000);
}

export const linkPath = (token: string): string => `/j/${token}`;
export const linkUrl = (base: string, token: string): string => `${base.replace(/\/+$/, "")}${linkPath(token)}`;

// ---- Which parts of the job are shown ---------------------------------------------------------------------------

export type JobField = "role" | "location" | "experience" | "skills" | "openings" | "description";

export const JOB_FIELDS: ReadonlyArray<{ key: JobField; label: string; hint?: string }> = [
  { key: "role", label: "Role title" },
  { key: "location", label: "Location" },
  { key: "experience", label: "Experience" },
  { key: "skills", label: "Skills" },
  { key: "openings", label: "Number of openings" },
  { key: "description", label: "Job description", hint: "The approved JD, with phone numbers and emails hidden." },
];

/** What a new link shows unless the consultant changes it. The description is off by default: the JD is the most detailed thing we hold. */
export const DEFAULT_FIELDS: readonly JobField[] = ["role", "location", "experience", "skills"];

const FIELD_KEYS = JOB_FIELDS.map((f) => f.key);

/** Keeps only known fields, in the usual order, once each. The role is always shown: a job page with no title makes no sense. */
export function parseFieldChoice(values: ReadonlyArray<unknown>): JobField[] {
  const chosen = new Set(values.filter((v): v is string => typeof v === "string"));
  chosen.add("role");
  return FIELD_KEYS.filter((k) => chosen.has(k));
}

/** The fields stored on a link, read back safely (an older or hand-edited row never breaks the page). */
export const storedFields = (stored: ReadonlyArray<string>): JobField[] => parseFieldChoice(stored);

// ---- Building the public job -----------------------------------------------------------------------------------

export interface JobSource {
  title: string;
  location: string | null;
  experienceMin: number | null;
  experienceMax: number | null;
  skills: string[];
  openings: number;
  /** The latest APPROVED job description's text, or null when there is none. */
  description: string | null;
  clientName: string;
}

export interface PublicJob {
  title: string;
  /** The client's name, only when the consultant chose to show it. */
  client: string | null;
  facts: Array<{ label: string; value: string }>;
  skills: string[];
  description: string | null;
}

/** Keys of the public job, in order. A test pins this list: adding something to the public page is a decision, not an accident. */
export const PUBLIC_JOB_KEYS = ["title", "client", "facts", "skills", "description"] as const;

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const URL_RE = /\b(?:https?:\/\/|www\.)\S+/gi;
const STOP = new Set(["and", "the", "pvt", "ltd", "llp", "limited", "private", "india", "inc", "company", "co", "corp", "group", "services", "solutions", "technologies", "industries"]);

/**
 * Replaces the client's name where it appears: the whole name, and each distinctive word of it of 4 or more letters
 * ("Acme Textiles Pvt Ltd" also hides a lone "Acme" or "Textiles"). Not perfect, which is why the consultant reads the page before sharing.
 */
export function redactClient(text: string, clientName: string): string {
  const full = clientName.trim();
  if (full.length < 3) return text;
  let out = text.replace(new RegExp(escapeRe(full), "gi"), "our client");
  const words = full.split(/[^A-Za-z0-9]+/).filter((w) => w.length >= 4 && !STOP.has(w.toLowerCase()));
  for (const w of words) out = out.replace(new RegExp(`\\b${escapeRe(w)}\\b`, "gi"), "our client");
  return out;
}

/** Phone numbers and emails masked (always, whatever the consultancy's masking switch says) and web links removed. */
export function publicText(text: string, opts: { hideClient: boolean; clientName: string }): string {
  let t = maskContactDetails(text).text.replace(URL_RE, "[link hidden]");
  if (opts.hideClient) t = redactClient(t, opts.clientName);
  return t.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

const years = (min: number | null, max: number | null): string | null => {
  if (min === null && max === null) return null;
  if (min !== null && max !== null) return min === max ? `${min} year${min === 1 ? "" : "s"}` : `${min} to ${max} years`;
  return min !== null ? `${min}+ years` : `Up to ${max} years`;
};

export function buildPublicJob(src: JobSource, fields: ReadonlyArray<JobField>, showClient: boolean): PublicJob {
  const on = new Set<JobField>(parseFieldChoice(fields));
  const hide = !showClient;
  const clean = (t: string): string => publicText(t, { hideClient: hide, clientName: src.clientName });
  const facts: Array<{ label: string; value: string }> = [];
  if (on.has("location") && src.location) facts.push({ label: "Location", value: clean(src.location) });
  const exp = on.has("experience") ? years(src.experienceMin, src.experienceMax) : null;
  if (exp) facts.push({ label: "Experience", value: exp });
  if (on.has("openings") && src.openings > 0) facts.push({ label: "Openings", value: String(src.openings) });
  return {
    title: clean(src.title),
    client: showClient ? src.clientName : null,
    facts,
    skills: on.has("skills") ? src.skills.map(clean).filter(Boolean).slice(0, 30) : [],
    description: on.has("description") && src.description ? clean(src.description).slice(0, 12_000) || null : null,
  };
}

/** One view per visitor per window, so a person refreshing the page (or a bot) does not inflate the count. */
export const VIEW_WINDOW_MS = 30 * 60_000;

export const shouldCountView = (lastViewAt: Date | null, now = new Date()): boolean => !lastViewAt || now.getTime() - lastViewAt.getTime() >= VIEW_WINDOW_MS;
