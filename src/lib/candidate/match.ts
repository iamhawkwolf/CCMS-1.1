// T6.6: "Suggest from pool". Scores how well a candidate fits a requisition, with the reasons in plain words.
import { skillKeys } from "./fields";

export interface MatchRequisition {
  skills: string[];
  location: string | null;
  experienceMin: number | null;
  experienceMax: number | null;
  noticeMaxDays: number | null;
  budgetMax: number | null;
}
export interface MatchCandidate {
  skills: string[];
  location: string | null;
  experienceYears: number | null;
  noticeDays: number | null;
  expectedCtc: number | null;
}
export interface Match {
  score: number;
  reasons: string[];
  gaps: string[];
  /** True when at least one skill or the location matched. Experience, notice and pay alone never make a suggestion. */
  core: boolean;
  /** Settles a tie in score: more skills, then a shorter notice, then lower pay expectation. Never shown as a percentage. */
  tiebreak: number;
}

/** The weights add to 100. Skills and place carry the most; experience, notice and pay break ties. */
const W = { skills: 50, location: 20, experience: 15, notice: 10, budget: 5 } as const;
/** Below this a candidate is not worth suggesting. */
export const MIN_SCORE = 30;

const words = (s: string | null): string[] => (s ?? "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);

/** "Bengaluru, hybrid" matches "Bangalore / Bengaluru": any shared place word counts, ignoring words like "hybrid". */
const FILLER = new Set(["hybrid", "remote", "onsite", "office", "work", "from", "home", "india"]);
export const sharesPlace = (a: string | null, b: string | null): boolean => {
  const x = words(a).filter((w) => !FILLER.has(w));
  const y = new Set(words(b).filter((w) => !FILLER.has(w)));
  return x.some((w) => y.has(w));
};

export function scoreCandidate(r: MatchRequisition, c: MatchCandidate): Match {
  const reasons: string[] = [];
  const gaps: string[] = [];
  // Only criteria the requisition actually states are scored; the rest are ignored, not counted against anyone.
  let possible = 0;
  let got = 0;
  let core = false;

  const want = skillKeys(r.skills);
  if (want.length) {
    possible += W.skills;
    const have = new Set(skillKeys(c.skills));
    const hit = want.filter((k) => have.has(k));
    got += Math.round((W.skills * hit.length) / want.length);
    if (hit.length) {
      reasons.push(`${hit.length} of ${want.length} skills`);
      core = true;
    }
    if (hit.length < want.length) gaps.push(`missing ${r.skills.filter((s) => !have.has(s.toLowerCase())).join(", ")}`);
  }
  if (r.location) {
    possible += W.location;
    if (sharesPlace(r.location, c.location)) {
      got += W.location;
      core = true;
      reasons.push("same location");
    } else gaps.push(c.location ? `based in ${c.location}` : "location not recorded");
  }
  if (r.experienceMin !== null || r.experienceMax !== null) {
    possible += W.experience;
    const y = c.experienceYears;
    if (y === null) gaps.push("experience not recorded");
    else if ((r.experienceMin === null || y >= r.experienceMin) && (r.experienceMax === null || y <= r.experienceMax)) {
      got += W.experience;
      reasons.push(`${y} years' experience`);
    } else gaps.push(`${y} years' experience`);
  }
  if (r.noticeMaxDays !== null) {
    possible += W.notice;
    if (c.noticeDays === null) gaps.push("notice period not recorded");
    else if (c.noticeDays <= r.noticeMaxDays) {
      got += W.notice;
      reasons.push(`${c.noticeDays} days' notice`);
    } else gaps.push(`${c.noticeDays} days' notice`);
  }
  if (r.budgetMax !== null) {
    possible += W.budget;
    if (c.expectedCtc !== null && c.expectedCtc <= r.budgetMax) {
      got += W.budget;
      reasons.push("expectation within budget");
    } else if (c.expectedCtc !== null) gaps.push("expects more than the budget");
  }
  // Scale to 100 so a requisition that states fewer criteria is not penalised.
  const skillHits = want.length ? want.filter((k) => new Set(skillKeys(c.skills)).has(k)).length : 0;
  const quick = c.noticeDays === null ? 0 : Math.max(0, 120 - c.noticeDays);
  const cheap = c.expectedCtc === null ? 0 : Math.max(0, 5_000_000 - c.expectedCtc) / 5_000_000;
  const tiebreak = skillHits * 1000 + quick * 5 + cheap * 100 + (c.experienceYears === null ? 0 : Math.min(c.experienceYears, 30));
  return { score: possible === 0 ? 0 : Math.round((got / possible) * 100), reasons, gaps, core, tiebreak };
}

export interface Suggestion<T> { candidate: T; match: Match }

/**
 * Best matches first. Skips anyone already on the requisition and anyone marked do-not-submit.
 * Needs skills or a location on the requisition to have anything to match on.
 */
export function suggest<T extends MatchCandidate & { id: string; name: string; doNotSubmit: boolean }>(r: MatchRequisition, pool: T[], exclude: ReadonlySet<string>, limit = 10): Suggestion<T>[] {
  if (r.skills.length === 0 && !r.location) return [];
  return pool
    .filter((c) => !c.doNotSubmit && !exclude.has(c.id))
    .map((candidate) => ({ candidate, match: scoreCandidate(r, candidate) }))
    .filter((s) => s.match.core && s.match.score >= MIN_SCORE)
    .sort((a, b) => b.match.score - a.match.score || b.match.tiebreak - a.match.tiebreak || a.candidate.name.localeCompare(b.candidate.name))
    .slice(0, limit);
}
