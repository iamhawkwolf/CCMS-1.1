// T6.5: finding the same person twice in the pool, and the plan for merging two records into one.
import type { CandidateDetails } from "./fields";

export interface DupeRow { id: string; name: string; phoneKey: string | null; emailKey: string | null; currentCompany: string | null }
export interface DupeGroup { ids: string[]; reasons: string[] }

const norm = (s: string | null | undefined): string => (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const KINDS: Array<{ why: string; key: (r: DupeRow) => string | null }> = [
  { why: "same phone number", key: (r) => r.phoneKey },
  { why: "same email address", key: (r) => r.emailKey },
  { why: "same name and company", key: (r) => (norm(r.name) && norm(r.currentCompany) ? `${norm(r.name)}|${norm(r.currentCompany)}` : null) },
];

/**
 * Groups of two or more records that are probably one person: the same phone, the same email, or the same name at the same
 * company. Records are chained, so A=B by phone and B=C by email gives one group of three. Biggest groups first.
 */
export function duplicateGroups(rows: DupeRow[]): DupeGroup[] {
  const parent = new Map<string, string>(rows.map((r) => [r.id, r.id]));
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    return r;
  };
  for (const { key } of KINDS) {
    const first = new Map<string, string>();
    for (const r of rows) {
      const k = key(r);
      if (!k) continue;
      const other = first.get(k);
      if (other) parent.set(find(r.id), find(other));
      else first.set(k, r.id);
    }
  }

  const members = new Map<string, DupeRow[]>();
  for (const r of rows) members.set(find(r.id), [...(members.get(find(r.id)) ?? []), r]);
  return [...members.values()]
    .filter((m) => m.length > 1)
    .map((m) => ({
      ids: m.map((r) => r.id),
      reasons: KINDS.filter(({ key }) => {
        const keys = m.map(key).filter((k): k is string => !!k);
        return new Set(keys).size < keys.length;
      }).map((k) => k.why),
    }))
    .sort((x, y) => y.ids.length - x.ids.length || x.ids[0]!.localeCompare(y.ids[0]!));
}

export interface MergeSide extends CandidateDetails {
  id: string;
  consentAt: Date | null;
  consentMethod: string | null;
  doNotSubmit: boolean;
  doNotSubmitReason: string | null;
}

export interface MergePatch {
  details: Partial<CandidateDetails>;
  /** Carry the other record's consent across when this one has none. */
  consentFromSource: boolean;
  doNotSubmit: { value: boolean; reason: string | null } | null;
}

/**
 * Keep `target`, fold `source` into it. Blanks on the target are filled from the source, skills and tags are combined,
 * and a do-not-submit flag on either record survives: merging must never make someone submittable again.
 */
export function planMerge(target: MergeSide, source: MergeSide): MergePatch {
  const details: Partial<CandidateDetails> = {};
  for (const k of ["phone", "email", "currentCompany", "location", "experienceYears", "currentCtc", "expectedCtc", "noticeDays"] as const) {
    if ((target[k] === null || target[k] === undefined) && source[k] !== null && source[k] !== undefined) (details as Record<string, unknown>)[k] = source[k];
  }
  const skills = [...target.skills];
  for (const s of source.skills) if (!skills.some((x) => x.toLowerCase() === s.toLowerCase())) skills.push(s);
  if (skills.length !== target.skills.length) details.skills = skills;
  const tags = [...new Set([...target.tags, ...source.tags])];
  if (tags.length !== target.tags.length) details.tags = tags;

  const flag = !target.doNotSubmit && source.doNotSubmit ? { value: true, reason: source.doNotSubmitReason } : null;
  return { details, consentFromSource: !target.consentAt && !!source.consentAt, doNotSubmit: flag };
}

/** Two records cannot be merged if both already have a profile on the same requisition: that would be the same person twice there. */
export function sharedRequisitions(a: string[], b: string[]): string[] {
  const set = new Set(a);
  return [...new Set(b.filter((x) => set.has(x)))];
}
