// KYC numbers: checking their shape, and the masked form that is shown on screen. Pure, so it is easy to test.
// PAN, Aadhaar and bank account are the sensitive ones: they are stored encrypted and shown masked (last four only).
export type KycKind = "pan" | "aadhaar" | "bank" | "uan" | "esi" | "ifsc";

const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;

/** Removes spaces and dashes, and upper-cases. */
export const squash = (raw: string): string => raw.replace(/[\s-]+/g, "").toUpperCase();

/** Returns the cleaned value, or an error message. Empty input is "no value" (null), not an error. */
export function checkKyc(kind: KycKind, raw: string | null | undefined): { ok: true; value: string | null } | { ok: false; error: string } {
  const v = squash(raw ?? "");
  if (!v) return { ok: true, value: null };
  switch (kind) {
    case "pan": return PAN.test(v) ? { ok: true, value: v } : { ok: false, error: "A PAN has 10 characters, like ABCDE1234F" };
    // "Aadhaar reference": the full 12 digits, or only the last 4 (enough for most records, and safer to keep).
    case "aadhaar": return /^\d{12}$/.test(v) || /^\d{4}$/.test(v) ? { ok: true, value: v } : { ok: false, error: "Enter the 12-digit Aadhaar number, or just its last 4 digits" };
    case "bank": return /^\d{6,18}$/.test(v) ? { ok: true, value: v } : { ok: false, error: "A bank account number has 6 to 18 digits" };
    case "uan": return /^\d{12}$/.test(v) ? { ok: true, value: v } : { ok: false, error: "A UAN has 12 digits" };
    case "esi": return /^\d{10}$|^\d{17}$/.test(v) ? { ok: true, value: v } : { ok: false, error: "An ESI number has 10 or 17 digits" };
    case "ifsc": return IFSC.test(v) ? { ok: true, value: v } : { ok: false, error: "An IFSC has 11 characters, like HDFC0001234" };
  }
}

/** "••••••234F": everything but the last four characters hidden. Short values are fully hidden. */
export function maskTail(value: string, visible = 4): string {
  const v = value.trim();
  if (v.length <= visible) return "•".repeat(Math.max(v.length, 4));
  return "•".repeat(v.length - visible) + v.slice(-visible);
}

/** Aadhaar is grouped in fours, the usual way it is read: "•••• •••• 1234". */
export function maskAadhaar(value: string): string {
  const v = squash(value);
  if (v.length === 12) return `•••• •••• ${v.slice(-4)}`;
  return `•••• ${v.slice(-4)}`;
}

/** A person's own details, as far as KYC goes for onboarding: which of the five are still missing. */
export interface KycPresence { pan: boolean; aadhaar: boolean; bank: boolean; uan: boolean; esi: boolean }

export const KYC_LABEL: Record<keyof KycPresence, string> = { pan: "PAN", aadhaar: "Aadhaar reference", bank: "Bank account", uan: "UAN", esi: "ESI number" };

/** UAN and ESI only apply when the client has PF or ESI; PAN, Aadhaar and bank are always needed to pay and file. */
export function kycMissing(p: KycPresence, opts: { needsUan?: boolean; needsEsi?: boolean } = {}): string[] {
  const out: string[] = [];
  if (!p.pan) out.push(KYC_LABEL.pan);
  if (!p.aadhaar) out.push(KYC_LABEL.aadhaar);
  if (!p.bank) out.push(KYC_LABEL.bank);
  if (opts.needsUan && !p.uan) out.push(KYC_LABEL.uan);
  if (opts.needsEsi && !p.esi) out.push(KYC_LABEL.esi);
  return out;
}
