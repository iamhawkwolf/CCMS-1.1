// T6.2 / T6.3: the candidate search form, read from and written to the address bar, so a saved search is a query string.
import type { Prisma } from "@prisma/client";
import { parseSkills } from "@/lib/requisition/rules";
import { parseTags, skillKeys } from "./fields";

export const SORTS = ["recent", "name", "experience", "ctc"] as const;
export type CandidateSort = (typeof SORTS)[number];
export const SORT_LABEL: Record<CandidateSort, string> = { recent: "Recently added", name: "Name A to Z", experience: "Most experience", ctc: "Lowest expected CTC" };

export interface CandidateFilter {
  q: string;
  /** Comma-separated; a candidate must have every one. */
  skills: string;
  location: string;
  expMin: number | null;
  expMax: number | null;
  /** Rupees per year, against the expected CTC. */
  ctcMin: number | null;
  ctcMax: number | null;
  tag: string;
  consent: "any" | "recorded" | "missing";
  /** "any" shows everyone; "hide" leaves out do-not-submit people; "only" shows just them. */
  dns: "any" | "hide" | "only";
  sort: CandidateSort;
}

export const DEFAULT_FILTER: CandidateFilter = { q: "", skills: "", location: "", expMin: null, expMax: null, ctcMin: null, ctcMax: null, tag: "", consent: "any", dns: "any", sort: "recent" };

type Params = Record<string, string | string[] | undefined>;
const one = (p: Params, k: string): string => {
  const v = p[k];
  return (Array.isArray(v) ? v[0] : v)?.trim().slice(0, 120) ?? "";
};
const num = (p: Params, k: string): number | null => {
  const t = one(p, k);
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 && n <= 1_000_000_000 ? n : null;
};

export function parseSearch(p: Params): CandidateFilter {
  const consent = one(p, "consent");
  const dns = one(p, "dns");
  const sort = one(p, "sort");
  return {
    q: one(p, "q"),
    skills: one(p, "skills"),
    location: one(p, "location"),
    expMin: num(p, "expMin"),
    expMax: num(p, "expMax"),
    ctcMin: num(p, "ctcMin"),
    ctcMax: num(p, "ctcMax"),
    tag: parseTags(one(p, "tag"))[0] ?? "",
    consent: consent === "recorded" || consent === "missing" ? consent : "any",
    dns: dns === "hide" || dns === "only" ? dns : "any",
    sort: (SORTS as readonly string[]).includes(sort) ? (sort as CandidateSort) : "recent",
  };
}

export function serializeSearch(f: CandidateFilter): string {
  const q = new URLSearchParams();
  const set = (k: string, v: string | number | null, def: string | number | null) => {
    if (v !== def && v !== "" && v !== null) q.set(k, String(v));
  };
  set("q", f.q, ""); set("skills", f.skills, ""); set("location", f.location, "");
  set("expMin", f.expMin, null); set("expMax", f.expMax, null); set("ctcMin", f.ctcMin, null); set("ctcMax", f.ctcMax, null);
  set("tag", f.tag, ""); set("consent", f.consent, "any"); set("dns", f.dns, "any"); set("sort", f.sort, "recent");
  return q.toString();
}

/** Anything the person typed that narrows the pool. Used to tell "no candidates yet" from "nothing matches". */
export const isFiltered = (f: CandidateFilter): boolean => serializeSearch({ ...f, sort: "recent" }) !== "";

/** The database filter. Always starts from the consultancy: nobody searches another account's pool. */
export function buildCandidateWhere(f: CandidateFilter, consultancyId: string): Prisma.CandidateWhereInput {
  const and: Prisma.CandidateWhereInput[] = [];

  if (f.q) {
    // "+91 98450" and "98450" should find the same people, so a country code typed on purpose is dropped.
    const allDigits = f.q.replace(/\D/g, "");
    const digits = /^\s*(\+|00)\s*91/.test(f.q) ? allDigits.replace(/^(00)?91/, "") : allDigits;
    const or: Prisma.CandidateWhereInput[] = [
      { name: { contains: f.q, mode: "insensitive" } },
      { email: { contains: f.q, mode: "insensitive" } },
      { currentCompany: { contains: f.q, mode: "insensitive" } },
    ];
    // A phone number can be typed with spaces or +91; compare digits only, from 4 digits up.
    if (digits.length >= 4) or.push({ phoneKey: { contains: digits.slice(-10) } });
    and.push({ OR: or });
  }
  const skills = skillKeys(parseSkills(f.skills));
  if (skills.length) and.push({ skillKeys: { hasEvery: skills } });
  if (f.location) and.push({ location: { contains: f.location, mode: "insensitive" } });
  if (f.expMin !== null) and.push({ experienceYears: { gte: f.expMin } });
  if (f.expMax !== null) and.push({ experienceYears: { lte: f.expMax } });
  if (f.ctcMin !== null) and.push({ expectedCtc: { gte: f.ctcMin } });
  if (f.ctcMax !== null) and.push({ expectedCtc: { lte: f.ctcMax } });
  if (f.tag) and.push({ tags: { has: f.tag } });
  if (f.consent === "recorded") and.push({ consentAt: { not: null } });
  if (f.consent === "missing") and.push({ consentAt: null });
  if (f.dns === "hide") and.push({ doNotSubmit: false });
  if (f.dns === "only") and.push({ doNotSubmit: true });

  return { consultancyId, ...(and.length ? { AND: and } : {}) };
}

export function candidateOrderBy(sort: CandidateSort): Prisma.CandidateOrderByWithRelationInput[] {
  switch (sort) {
    case "name":
      return [{ name: "asc" }];
    case "experience":
      return [{ experienceYears: { sort: "desc", nulls: "last" } }, { name: "asc" }];
    case "ctc":
      return [{ expectedCtc: { sort: "asc", nulls: "last" } }, { name: "asc" }];
    default:
      return [{ createdAt: "desc" }];
  }
}
