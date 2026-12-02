// Sends one email and records what happened (T3.1). Callers pass content, not HTML: the branding and escaping
// happen here. No message body is stored, only who, which template and the outcome.
import type { EmailStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { logoSrc, safeBrandColor } from "@/lib/account/logo";
import { emailBaseUrl } from "./base-url";
import { getProvider } from "./provider";
import { renderEmail, type Brand, type EmailContent } from "./render";

export interface SendInput {
  /** Whose brand and whose "demo" rules apply. Null only for mail with no consultancy. */
  consultancyId: string | null;
  to: string;
  content: EmailContent;
}

export interface SendOutcome { status: EmailStatus; ok: boolean; error?: string }

/** Addresses reserved for examples and tests (RFC 2606) can never be real mailboxes. */
export const isReservedAddress = (to: string): boolean => /@([^@]+\.)?(test|invalid|example|localhost)$/i.test(to) || /[@.]example\.(com|org|net)$/i.test(to);

const oneLine = (s: string): string => s.replace(/[\r\n]+/g, " ").trim().slice(0, 200);

export async function sendEmail(input: SendInput, opts: { fetchImpl?: typeof fetch; env?: Record<string, string | undefined> } = {}): Promise<SendOutcome> {
  const to = input.to.trim().toLowerCase();
  const c = input.consultancyId
    ? await db.consultancy.findUnique({ where: { id: input.consultancyId }, select: { id: true, name: true, isDemo: true, brandColor: true, logoKey: true, logoUpdatedAt: true, contactEmail: true } })
    : null;
  const base = await emailBaseUrl();
  const brand: Brand = {
    name: c?.name ?? "Banyanroot",
    logoUrl: c && base && logoSrc(c) ? `${base}${logoSrc(c)}` : null,
    color: safeBrandColor(c?.brandColor),
    contactEmail: c?.contactEmail ?? null,
  };
  const { subject: rawSubject, html, text } = renderEmail(input.content, brand);
  const subject = oneLine(rawSubject);
  const env = opts.env ?? process.env;
  const provider = getProvider(env, opts.fetchImpl);
  const providerName = "send" in provider ? provider.name : (env.EMAIL_PROVIDER ?? "console");

  const log = (status: EmailStatus, extra: { error?: string; providerMessageId?: string | null; attempts?: number } = {}) =>
    db.emailLog.create({ data: { consultancyId: c?.id ?? null, to, template: input.content.kind, subject, status, provider: providerName, error: extra.error ?? null, providerMessageId: extra.providerMessageId ?? null, attempts: extra.attempts ?? 1 } }).catch((e) => console.error("[email] could not write the log:", e instanceof Error ? e.message : e));

  // Demo accounts have made-up addresses that could belong to real people: nothing ever leaves.
  if (c?.isDemo || isReservedAddress(to)) {
    await log("DEMO");
    return { status: "DEMO", ok: true };
  }
  // An address that bounced or reported us as spam is not tried again.
  const bad = await db.emailLog.findFirst({ where: { to, status: { in: ["BOUNCED", "COMPLAINED"] } }, select: { id: true } });
  if (bad) {
    await log("SUPPRESSED", { error: "This address bounced or complained before" });
    return { status: "SUPPRESSED", ok: false, error: "This address bounced before, so we did not send to it again." };
  }
  if (!("send" in provider)) {
    const error = `Email is not set up: add ${provider.notReady.join(" and ")}`;
    await log("FAILED", { error });
    return { status: "FAILED", ok: false, error };
  }

  const msg = { to, subject, html, text, fromName: brand.name, replyTo: brand.contactEmail };
  let attempts = 1;
  let res = await provider.send(msg);
  if (!res.ok && res.transient) { attempts = 2; res = await provider.send(msg); } // one quick retry for a hiccup
  if (res.ok) {
    const status: EmailStatus = res.logged ? "LOGGED" : "SENT";
    await log(status, { providerMessageId: res.id, attempts });
    return { status, ok: true };
  }
  await log("FAILED", { error: res.error, attempts });
  return { status: "FAILED", ok: false, error: res.error };
}

/** Plain-words version of an outcome for the person who clicked something. */
export function describeOutcome(o: SendOutcome): string {
  switch (o.status) {
    case "SENT": return "Email sent.";
    case "LOGGED": return "Email is not switched on yet (provider is set to console), so nothing was sent.";
    case "DEMO": return "Demo account: nothing is ever emailed.";
    case "SUPPRESSED": return o.error ?? "Not sent.";
    default: return `The email could not be sent. ${o.error ?? ""}`.trim();
  }
}
