// T7.7: what the consultant changed after the reader filled the form. Kept only when the consultancy agreed, and only for
// fields that do not identify a person: no name, phone or email, and never the resume text itself.

export const CORRECTABLE = ["currentCompany", "experienceYears", "currentCtc", "expectedCtc", "noticeDays", "location", "skills", "education", "employers"] as const;
export type CorrectableField = (typeof CORRECTABLE)[number];

type Value = string | number | string[] | null | undefined;

const norm = (v: Value): string | null => {
  if (v === null || v === undefined) return null;
  const s = Array.isArray(v) ? v.map((x) => x.trim().toLowerCase()).filter(Boolean).sort().join("|") : String(v).trim().toLowerCase();
  return s === "" ? null : s;
};
const show = (v: Value): string | null => {
  if (v === null || v === undefined) return null;
  const s = Array.isArray(v) ? v.join(", ") : String(v).trim();
  return s === "" ? null : s.slice(0, 200);
};

export interface Correction { field: CorrectableField; extracted: string | null; corrected: string | null }

/** Fields where the submitted value differs from what the reader produced, including ones it missed and ones it should not have filled. */
export function diffCorrections(extracted: Partial<Record<CorrectableField, Value>>, submitted: Partial<Record<CorrectableField, Value>>): Correction[] {
  const out: Correction[] = [];
  for (const field of CORRECTABLE) {
    if (norm(extracted[field]) !== norm(submitted[field])) out.push({ field, extracted: show(extracted[field]), corrected: show(submitted[field]) });
  }
  return out;
}
