// The one place that knows how an email leaves the server. Everything else builds a message and calls send().
// EMAIL_PROVIDER=console (default) prints a one-line note and sends nothing. EMAIL_PROVIDER=resend sends through
// Resend's HTTPS API (no library needed). Another provider (Amazon SES, SMTP) is one more class below.
export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Shown as the sender's name; the address always comes from EMAIL_FROM. */
  fromName?: string;
  replyTo?: string | null;
}

export type SendResult = { ok: true; id: string | null; logged?: boolean } | { ok: false; error: string; transient: boolean };

export interface EmailProvider { readonly name: string; send(msg: EmailMessage): Promise<SendResult> }

export type ProviderName = "console" | "resend";

export interface EmailConfig { provider: ProviderName; ready: boolean; missing: string[]; fromAddress: string | null }

type Env = Record<string, string | undefined>;

/** Reads the environment and says what is set. `ready` is false when a real provider is chosen but not fully configured. */
export function emailConfig(env: Env = process.env): EmailConfig {
  const chosen = (env.EMAIL_PROVIDER ?? "console").trim().toLowerCase();
  if (chosen === "resend") {
    const missing = [!env.RESEND_API_KEY && "RESEND_API_KEY", !addressOf(env.EMAIL_FROM) && "EMAIL_FROM"].filter(Boolean) as string[];
    return { provider: "resend", ready: missing.length === 0, missing, fromAddress: addressOf(env.EMAIL_FROM) };
  }
  return { provider: "console", ready: true, missing: [], fromAddress: addressOf(env.EMAIL_FROM) };
}

/** "Name <a@b.in>" or "a@b.in" -> "a@b.in"; anything that is not a plain address -> null. */
export function addressOf(from: string | undefined): string | null {
  if (!from) return null;
  const m = from.match(/<([^<>\s]+)>\s*$/);
  const addr = (m ? m[1]! : from).trim();
  return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(addr) ? addr : null;
}

/** A From header with a display name that cannot break out of the header (no quotes, angle brackets or line breaks). */
export function fromHeader(address: string, displayName = "Banyanroot"): string {
  const clean = displayName.replace(/[\r\n"<>\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "Banyanroot";
  return `"${clean}" <${address}>`;
}

class ConsoleProvider implements EmailProvider {
  readonly name = "console";
  async send(msg: EmailMessage): Promise<SendResult> {
    // Subject only: invitation and reset emails carry secret links that do not belong in logs.
    console.log(`[email:console] to=${msg.to} subject=${JSON.stringify(msg.subject)} (not sent)`);
    return { ok: true, id: null, logged: true };
  }
}

class ResendProvider implements EmailProvider {
  readonly name = "resend";
  constructor(private apiKey: string, private address: string, private fetchImpl: typeof fetch) {}
  async send(msg: EmailMessage): Promise<SendResult> {
    try {
      const res = await this.fetchImpl("https://api.resend.com/emails", {
        method: "POST",
        headers: { authorization: `Bearer ${this.apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({ from: fromHeader(this.address, msg.fromName), to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text, ...(msg.replyTo ? { reply_to: msg.replyTo } : {}) }),
        signal: AbortSignal.timeout(10_000),
      });
      const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
      if (res.ok) return { ok: true, id: body.id ?? null };
      // 429 and 5xx are worth another try; the other 4xx (bad address, unverified domain, bad key) are not.
      return { ok: false, error: `Resend ${res.status}: ${body.message ?? body.name ?? "request failed"}`, transient: res.status === 429 || res.status >= 500 };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "Network error", transient: true };
    }
  }
}

export function getProvider(env: Env = process.env, fetchImpl: typeof fetch = fetch): EmailProvider | { notReady: string[] } {
  const cfg = emailConfig(env);
  if (!cfg.ready) return { notReady: cfg.missing };
  return cfg.provider === "resend" ? new ResendProvider(env.RESEND_API_KEY!, cfg.fromAddress!, fetchImpl) : new ConsoleProvider();
}
