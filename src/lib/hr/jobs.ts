// Job history: a list of changes, each from a date. The current job is the latest change that has already started.
export interface JobChange { effectiveFrom: Date; designation: string | null; department: string | null; managerId: string | null; annualCtc: number | null }

export interface CurrentJob { designation: string | null; department: string | null; managerId: string | null; annualCtc: number | null }

/**
 * Folds the history up to `today` into the current values. A change that leaves a field blank keeps the earlier
 * value, so recording only a pay rise does not wipe the designation.
 */
export function currentJob(history: JobChange[], today: Date): CurrentJob {
  const cur: CurrentJob = { designation: null, department: null, managerId: null, annualCtc: null };
  for (const h of [...history].sort((a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime())) {
    if (h.effectiveFrom.getTime() > today.getTime()) break;
    if (h.designation !== null) cur.designation = h.designation;
    if (h.department !== null) cur.department = h.department;
    if (h.managerId !== null) cur.managerId = h.managerId;
    if (h.annualCtc !== null) cur.annualCtc = h.annualCtc;
  }
  return cur;
}

/** Percentage change from one CTC to the next, one decimal ("+9.1%"), or null when either is missing. */
export function ctcChange(from: number | null, to: number | null): string | null {
  if (!from || to === null) return null;
  const pct = ((to - from) / from) * 100;
  return `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%`;
}
