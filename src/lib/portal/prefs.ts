// Notification preferences (T27.7, T25.4), pure and free of server-only imports so the form component can use it.

// ---- notification preferences (T27.7, T25.4) --------------------------------------------------------------------------------------

export interface PrefInput { emailOn: boolean; whatsappOn: boolean; inAppOn: boolean; quietStart: number | null; quietEnd: number | null; mutedTemplates: string[] }
export const DEFAULT_PREFS: PrefInput = { emailOn: true, whatsappOn: true, inAppOn: true, quietStart: null, quietEnd: null, mutedTemplates: [] };

export function checkPrefs(i: { quietStart: number | null; quietEnd: number | null }): string | null {
  const ok = (h: number | null) => h === null || (Number.isInteger(h) && h >= 0 && h <= 23);
  if (!ok(i.quietStart) || !ok(i.quietEnd)) return "Quiet hours are whole hours from 0 to 23";
  if ((i.quietStart === null) !== (i.quietEnd === null)) return "Set both the start and the end of quiet hours, or neither";
  if (i.quietStart !== null && i.quietStart === i.quietEnd) return "Quiet hours cannot start and end at the same hour";
  return null;
}

/** Is this hour (0 to 23, Indian time) inside quiet hours? A range such as 21 to 7 runs past midnight. */
export function inQuietHours(hour: number, start: number | null, end: number | null): boolean {
  if (start === null || end === null || start === end) return false;
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

export const hourLabel = (h: number): string => `${h === 0 ? 12 : h > 12 ? h - 12 : h}:00 ${h < 12 ? "am" : "pm"}`;
