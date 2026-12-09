// Checks the server's settings before and after going live (T29): what is missing, weak, or still set for development.
import { loadKey } from "@/lib/crypto/secret";

export interface EnvProblem { level: "error" | "warn"; key: string; message: string }
type Env = Record<string, string | undefined>;

const PLACEHOLDER = /change-?me|your[-_ ]|example|placeholder|xxxx/i;
const weak = (v: string | undefined, min: number): boolean => !v || v.length < min || PLACEHOLDER.test(v);

/** `production` is true for a live server; development settings are allowed to be loose. */
export function checkEnv(env: Env, production: boolean): EnvProblem[] {
  const out: EnvProblem[] = [];
  const add = (level: EnvProblem["level"], key: string, message: string) => out.push({ level, key, message });
  const hard = production ? "error" : "warn";

  if (!env.DATABASE_URL) add("error", "DATABASE_URL", "Not set: the app cannot start without a database.");
  else if (production && /@(localhost|127\.0\.0\.1)[:/]/.test(env.DATABASE_URL)) add("error", "DATABASE_URL", "Points at this machine. A live server needs a hosted database.");

  if (weak(env.SESSION_SECRET, 16)) add(hard, "SESSION_SECRET", "Missing, under 16 characters, or still the example text. Anyone who knows it can forge a sign-in. Generate: openssl rand -base64 32");
  if (weak(env.CRON_SECRET, 16)) add(production ? "warn" : "warn", "CRON_SECRET", "Missing or weak. Needed for /api/cron and the deep health check; not needed if you run `npm run worker` instead.");

  try { loadKey(env.ENCRYPTION_KEY); } catch (e) { add(hard, "ENCRYPTION_KEY", `${e instanceof Error ? e.message : "Invalid"} Keep a copy of the key somewhere safe.`); }

  if (production) {
    if (!env.APP_URL) add("error", "APP_URL", "Not set: emailed and WhatsApp links need the public address.");
    else if (!/^https:\/\//i.test(env.APP_URL)) add("error", "APP_URL", "Must start with https:// on a live server.");
    else if (/localhost|127\.0\.0\.1/.test(env.APP_URL)) add("error", "APP_URL", "Still points at localhost.");
    if (env.DEMO_MODE === "1") add("warn", "DEMO_MODE", "One-click demo sign-in is on. Turn it off unless this is a demo server.");
    if (env.ALLOW_SIGNUP === "1") add("warn", "ALLOW_SIGNUP", "Open sign-up is on: anyone can create a consultancy. Turn it off unless you want that.");
    if ((env.EMAIL_PROVIDER ?? "console") === "console") add("warn", "EMAIL_PROVIDER", "Emails are only printed to the log, not sent.");
    if ((env.WHATSAPP_PROVIDER ?? "console") === "console") add("warn", "WHATSAPP_PROVIDER", "WhatsApp messages are only printed to the log, not sent.");
    if (env.VERCEL && !env.BLOB_READ_WRITE_TOKEN) add("error", "BLOB_READ_WRITE_TOKEN", "Uploads need file storage: add a Vercel Blob store to the project.");
    if (!env.VERCEL && !env.BLOB_READ_WRITE_TOKEN && !env.UPLOAD_DIR) add("warn", "UPLOAD_DIR", "Files go to ./uploads on this server's disk. Put it on a persistent, backed-up disk, or set UPLOAD_DIR.");
  }

  if (env.EMAIL_PROVIDER === "resend" && !env.RESEND_API_KEY) add("error", "RESEND_API_KEY", "EMAIL_PROVIDER is resend but the key is missing.");
  if (env.EMAIL_PROVIDER === "resend" && !env.EMAIL_FROM) add("error", "EMAIL_FROM", "EMAIL_PROVIDER is resend but the sender address is missing.");
  if (env.WHATSAPP_PROVIDER === "cloud") {
    for (const k of ["WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN"]) if (!env[k]) add("error", k, "WHATSAPP_PROVIDER is cloud but this is missing.");
  }
  // T45: Razorpay keys come as a pair; auto-debit also needs its own webhook secret, or charges are never recorded.
  if (!!env.RAZORPAY_KEY_ID !== !!env.RAZORPAY_KEY_SECRET) add("error", env.RAZORPAY_KEY_ID ? "RAZORPAY_KEY_SECRET" : "RAZORPAY_KEY_ID", "Razorpay needs both RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.");
  if (env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET && !env.RAZORPAY_BILLING_WEBHOOK_SECRET) add("warn", "RAZORPAY_BILLING_WEBHOOK_SECRET", "Missing. Customers' auto-debit charges will not be recorded until you add the billing webhook in Razorpay and set its secret here.");
  return out;
}

export const hasErrors = (p: EnvProblem[]): boolean => p.some((x) => x.level === "error");
