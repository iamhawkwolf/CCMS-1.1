// Formatting for values that go into letters: Indian rupee amounts (with lakh/crore grouping and in words) and dates.

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-12-05" -> "05 December 2026". Anything that is not a plain ISO date is returned as typed. */
export function formatDateLong(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return iso;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return iso;
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCMonth() !== mo - 1) return iso; // 31 February and the like
  return `${String(d).padStart(2, "0")} ${MONTHS[mo - 1]} ${y}`;
}

/** Reads "12,00,000", "₹ 1200000", "12.5" and the like. Returns null when it is not a number. */
export function parseAmount(raw: string): number | null {
  const cleaned = raw.replace(/[₹,\s]|rs\.?|inr/gi, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n <= 99_99_99_99_999 ? n : null;
}

/** 1200000 -> "₹12,00,000". Not a number: returned as typed. */
export function formatInr(raw: string): string {
  const n = parseAmount(raw);
  if (n === null) return raw;
  return "₹" + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2, minimumFractionDigits: Number.isInteger(n) ? 0 : 2 }).format(n);
}

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function below100(n: number): string {
  return n < 20 ? ONES[n]! : TENS[Math.floor(n / 10)]! + (n % 10 ? " " + ONES[n % 10] : "");
}
function below1000(n: number): string {
  const h = Math.floor(n / 100), r = n % 100;
  return [h ? ONES[h] + " Hundred" : "", r ? below100(r) : ""].filter(Boolean).join(" ");
}

/** Indian number words: 1250000 -> "Twelve Lakh Fifty Thousand". */
export function numberToWordsIndian(n: number): string {
  if (n === 0) return "Zero";
  const parts: string[] = [];
  let rest = Math.floor(n);
  for (const [unit, name] of [[1_00_00_000, "Crore"], [1_00_000, "Lakh"], [1000, "Thousand"]] as const) {
    const q = Math.floor(rest / unit);
    if (q) { parts.push((q >= 100 ? numberToWordsIndian(q) : below100(q)) + " " + name); rest -= q * unit; }
  }
  if (rest) parts.push(below1000(rest));
  return parts.join(" ");
}

/** 1250000 -> "Rupees Twelve Lakh Fifty Thousand Only"; 1250.5 -> "Rupees One Thousand Two Hundred Fifty and Fifty Paise Only". */
export function inrInWords(raw: string): string {
  const n = parseAmount(raw);
  if (n === null) return raw;
  const rupees = Math.floor(n);
  const paise = Math.round((n - rupees) * 100);
  return `Rupees ${numberToWordsIndian(rupees)}${paise ? ` and ${numberToWordsIndian(paise)} Paise` : ""} Only`;
}

const titleCase = (s: string): string => s.toLowerCase().replace(/(^|[\s-])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());

export const FORMATTERS: Record<string, (v: string) => string> = {
  upper: (v) => v.toUpperCase(),
  lower: (v) => v.toLowerCase(),
  title: titleCase,
  date: formatDateLong,
  inr: formatInr,
  words: inrInWords,
};

export const FORMATTER_NAMES = Object.keys(FORMATTERS);
