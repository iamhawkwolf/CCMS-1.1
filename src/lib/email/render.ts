// Branded email bodies (T3.5). Pure: given the consultancy's brand and some facts, returns subject, html and text.
// Every dynamic value is escaped, and links must be http(s). Inline styles only, because mail apps strip stylesheets.
export interface Brand {
  name: string;
  /** Absolute address of the logo, or null. */
  logoUrl: string | null;
  /** "#rrggbb" or null for the standard blue. */
  color: string | null;
  contactEmail?: string | null;
}

export type EmailContent =
  | { kind: "invite"; inviteeName: string; inviterName: string | null; roleLabel: string; clientName: string | null; url: string; days: number }
  | { kind: "password_reset"; name: string; url: string; minutes: number }
  | { kind: "password_changed"; name: string; signInUrl: string }
  | { kind: "share_link"; fromName: string; title: string; note: string | null; url: string; expiresOn: string | null }
  | { kind: "notice"; title: string; body: string; url: string | null; label: string | null; /** For people outside the consultancy: a link to stop these emails. */ unsubscribeUrl?: string | null }
  | { kind: "test"; name: string };

export interface Rendered { subject: string; html: string; text: string }

const DEFAULT_COLOR = "#458eec";

export const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** A link is used only if it is http or https; anything else (javascript:, data:) is dropped. */
export function safeUrl(u: string | null | undefined): string | null {
  if (!u) return null;
  try {
    const p = new URL(u);
    return p.protocol === "https:" || p.protocol === "http:" ? p.toString() : null;
  } catch {
    return null;
  }
}

const hex = (c: string | null): string => (c && /^#[0-9a-fA-F]{6}$/.test(c) ? c.toLowerCase() : DEFAULT_COLOR);

/** Black or white text, whichever reads better on the colour (WCAG relative luminance). */
export function onColor(bg: string): "#060b0b" | "#ffffff" {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.35 ? "#060b0b" : "#ffffff";
}

interface Parts { subject: string; heading: string; paragraphs: string[]; button?: { label: string; url: string } | null; foot?: string[] }

function layout(brand: Brand, p: Parts): Rendered {
  const color = hex(brand.color);
  const btn = p.button && safeUrl(p.button.url) ? { label: p.button.label, url: safeUrl(p.button.url)! } : null;
  const logo = safeUrl(brand.logoUrl);
  const foot = [...(p.foot ?? []), brand.contactEmail ? `Questions? Write to ${brand.contactEmail}.` : "", `Sent on behalf of ${brand.name} through Banyanroot.`].filter(Boolean);

  const html = `<!doctype html><html><body style="margin:0;background:#eff3f4;font-family:Arial,Helvetica,sans-serif;color:#060b0b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eff3f4"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;border-top:5px solid ${color}">
<tr><td style="padding:28px 28px 8px">
${logo ? `<img src="${esc(logo)}" alt="${esc(brand.name)}" height="40" style="display:block;height:40px;max-width:200px;margin:0 0 16px">` : `<div style="font-weight:700;font-size:15px;margin:0 0 16px">${esc(brand.name)}</div>`}
<h1 style="font-size:20px;line-height:1.3;margin:0 0 12px">${esc(p.heading)}</h1>
${p.paragraphs.map((t) => `<p style="font-size:15px;line-height:1.55;margin:0 0 12px">${esc(t)}</p>`).join("\n")}
${btn ? `<p style="margin:20px 0"><a href="${esc(btn.url)}" style="display:inline-block;background:${color};color:${onColor(color)};text-decoration:none;font-weight:700;font-size:15px;padding:12px 22px;border-radius:10px">${esc(btn.label)}</a></p>
<p style="font-size:12px;line-height:1.5;color:#666a6b;margin:0 0 12px">If the button does not work, copy this address into your browser:<br><span style="word-break:break-all">${esc(btn.url)}</span></p>` : ""}
</td></tr>
<tr><td style="padding:12px 28px 24px;border-top:1px solid #e7ebec">${foot.map((t) => `<p style="font-size:12px;line-height:1.5;color:#666a6b;margin:6px 0 0">${esc(t)}</p>`).join("\n")}</td></tr>
</table></td></tr></table></body></html>`;

  const text = [p.heading, "", ...p.paragraphs.flatMap((t) => [t, ""]), ...(btn ? [`${btn.label}: ${btn.url}`, ""] : []), "--", ...foot].join("\n");
  return { subject: p.subject, html, text };
}

export function renderEmail(c: EmailContent, brand: Brand): Rendered {
  switch (c.kind) {
    case "invite":
      return layout(brand, {
        subject: `${brand.name} has invited you to Banyanroot`,
        heading: `Join ${brand.name}`,
        paragraphs: [
          `Hello ${c.inviteeName},`,
          `${c.inviterName ? `${c.inviterName} has` : "You have been"} invited you as ${c.roleLabel}${c.clientName ? ` for ${c.clientName}` : ""}. Choose a password to finish setting up your login.`,
          `This link works once and expires in ${c.days} days.`,
        ],
        button: { label: "Set my password", url: c.url },
        foot: ["If you were not expecting this invitation, you can ignore this email."],
      });
    case "password_reset":
      return layout(brand, {
        subject: "Reset your password",
        heading: "Reset your password",
        paragraphs: [`Hello ${c.name},`, `Someone asked to reset the password for your account. Use the button to choose a new one. The link works once and expires in ${c.minutes} minutes.`],
        button: { label: "Choose a new password", url: c.url },
        foot: ["If you did not ask for this, ignore this email. Your password stays the same."],
      });
    case "password_changed":
      return layout(brand, {
        subject: "Your password was changed",
        heading: "Your password was changed",
        paragraphs: [`Hello ${c.name},`, "The password for your account was just changed, and you were signed out on other devices.", "If this was you, there is nothing to do. If it was not, reset your password now and tell your admin."],
        button: { label: "Go to sign in", url: c.signInUrl },
      });
    case "share_link":
      return layout(brand, {
        subject: `${c.fromName} shared "${c.title}" with you`,
        heading: c.title,
        paragraphs: [`${c.fromName} shared this with you.`, ...(c.note ? [c.note] : []), ...(c.expiresOn ? [`The link is open until ${c.expiresOn}.`] : [])],
        button: { label: "Open", url: c.url },
        foot: ["The link is for you. Please do not forward it."],
      });
    case "notice":
      return layout(brand, { subject: c.title, heading: c.title, paragraphs: c.body ? [c.body] : [], button: c.url ? { label: c.label ?? "Open", url: c.url } : null, foot: c.unsubscribeUrl ? [`To stop getting these emails, open ${c.unsubscribeUrl}`] : undefined });
    case "test":
      return layout(brand, { subject: "Test email from Banyanroot", heading: "Email is working", paragraphs: [`Hello ${c.name},`, "This is a test message. If you can read it, your email settings are right."] });
  }
}
