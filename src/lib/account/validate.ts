// Checks for the consultancy's business details (T2.1). Pure functions: the form action calls parseBusiness and
// shows the first error per field. Empty optional fields become null.
import { STATES } from "@/lib/compliance/rules";

/** GST state codes (the first two digits of a GSTIN) for the states the app knows about. */
export const GST_STATE_CODE: Record<string, string> = { AP: "37", DL: "07", GJ: "24", HR: "06", KA: "29", KL: "32", MH: "27", RJ: "08", TN: "33", TS: "36", UP: "09", WB: "19" };

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const TAN = /^[A-Z]{4}\d{5}[A-Z]$/;
const PAN = /^[A-Z]{5}\d{4}[A-Z]$/;
const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const UPI = /^[\w.\-]{2,}@[A-Za-z][A-Za-z0-9]{1,}$/;
const HEX = /^#[0-9a-fA-F]{6}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface BusinessInput {
  name: string;
  gstin: string | null;
  pan: string | null;
  state: string | null;
  address: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  bankAccountName: string | null;
  bankAccountNo: string | null;
  bankIfsc: string | null;
  bankName: string | null;
  upiId: string | null;
  brandColor: string | null;
}

export type BusinessResult = { ok: true; data: BusinessInput } | { ok: false; errors: Partial<Record<keyof BusinessInput, string>> };

export function parseBusiness(raw: Record<string, string | undefined>): BusinessResult {
  const get = (k: string) => (raw[k] ?? "").trim();
  const opt = (k: string, upper = false) => { const v = get(k); return v === "" ? null : upper ? v.toUpperCase().replace(/\s+/g, "") : v; };
  const errors: Partial<Record<keyof BusinessInput, string>> = {};

  const name = get("name");
  if (name.length < 2) errors.name = "Enter the consultancy's name";

  const gstin = opt("gstin", true);
  if (gstin && !GSTIN.test(gstin)) errors.gstin = "A GSTIN has 15 characters, like 29ABCDE1234F1Z5";
  const pan = opt("pan", true);
  if (pan && !PAN.test(pan)) errors.pan = "A PAN has 10 characters, like ABCDE1234F";

  const state = opt("state");
  if (state && !STATES[state]) errors.state = "Pick a state from the list";

  // The GSTIN carries the state and the PAN inside it; a mismatch means one of them was typed wrong.
  if (gstin && !errors.gstin && state && !errors.state) {
    const code = GST_STATE_CODE[state];
    if (code && !gstin.startsWith(code)) errors.gstin = `This GSTIN starts with ${gstin.slice(0, 2)}, but ${STATES[state]} is ${code}`;
  }
  if (gstin && !errors.gstin && pan && !errors.pan && gstin.slice(2, 12) !== pan) errors.pan = "The PAN does not match the one inside the GSTIN";

  const contactEmail = opt("contactEmail");
  if (contactEmail && !EMAIL.test(contactEmail)) errors.contactEmail = "Enter a valid email";

  let contactPhone = opt("contactPhone");
  if (contactPhone) {
    const digits = contactPhone.replace(/\D/g, "");
    if (digits.length < 8 || digits.length > 13) errors.contactPhone = "Enter a phone number with 8 to 13 digits";
    else contactPhone = contactPhone.replace(/\s+/g, " ");
  }

  const bankAccountNo = opt("bankAccountNo", true);
  if (bankAccountNo && !/^\d{9,18}$/.test(bankAccountNo)) errors.bankAccountNo = "An account number has 9 to 18 digits";
  const bankIfsc = opt("bankIfsc", true);
  if (bankIfsc && !IFSC.test(bankIfsc)) errors.bankIfsc = "An IFSC has 11 characters, like HDFC0001234";
  const upiId = opt("upiId");
  if (upiId && !UPI.test(upiId)) errors.upiId = "A UPI ID looks like name@bank";
  const brandColor = opt("brandColor");
  if (brandColor && !HEX.test(brandColor)) errors.brandColor = "Use a colour like #458eec";

  // A partly filled bank block is useless on an invoice: all or nothing for the account.
  const anyBank = bankAccountNo || bankIfsc;
  if (anyBank && !errors.bankAccountNo && !errors.bankIfsc) {
    if (!bankAccountNo) errors.bankAccountNo = "Add the account number, or clear the IFSC";
    if (!bankIfsc) errors.bankIfsc = "Add the IFSC, or clear the account number";
  }

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    data: { name, gstin, pan, state, address: opt("address"), contactEmail, contactPhone, bankAccountName: opt("bankAccountName"), bankAccountNo, bankIfsc, bankName: opt("bankName"), upiId, brandColor: brandColor?.toLowerCase() ?? null },
  };
}

/** Bank and UPI lines for the foot of an invoice; empty when nothing is set. */
export function paymentLines(c: { bankAccountName: string | null; bankAccountNo: string | null; bankIfsc: string | null; bankName: string | null; upiId: string | null }): string[] {
  const out: string[] = [];
  if (c.bankAccountNo && c.bankIfsc) out.push(`${c.bankAccountName ? c.bankAccountName + ", " : ""}A/c ${c.bankAccountNo}, IFSC ${c.bankIfsc}${c.bankName ? ", " + c.bankName : ""}`);
  if (c.upiId) out.push(`UPI ${c.upiId}`);
  return out;
}

/** A client company's GSTIN and TAN: written in capitals, in the right shape, and the GSTIN's first two digits match the state. Returns the first problem, or null. */
export function checkClientTaxIds(i: { gstin?: string | null; tan?: string | null; state: string }): { error: string | null; gstin: string | null; tan: string | null } {
  const gstin = i.gstin ? i.gstin.replace(/\s+/g, "").toUpperCase() : null;
  const tan = i.tan ? i.tan.replace(/\s+/g, "").toUpperCase() : null;
  if (gstin && !GSTIN.test(gstin)) return { error: "A GSTIN has 15 characters, like 29ABCDE1234F1Z5. Check it, or leave it blank for now.", gstin, tan };
  const code = GST_STATE_CODE[i.state];
  if (gstin && code && !gstin.startsWith(code)) return { error: `This GSTIN starts with ${gstin.slice(0, 2)}, but the state you picked is ${code}. One of them is wrong.`, gstin, tan };
  if (tan && !TAN.test(tan)) return { error: "A TAN has 10 characters, like BLRA12345B. Check it, or leave it blank.", gstin, tan };
  return { error: null, gstin, tan };
}
