"use server";
import { blockedMs, clientIp, hit, keyFor } from "@/lib/auth/limits";
import { lockMessage } from "@/lib/auth/ratelimit";
import { isBot, parseApplication } from "@/lib/joblink/apply";
import { loadPublicLink, submitApplication } from "@/lib/services/job-link";

export type ApplyState = { ok: true } | { ok: false; error: string };

/**
 * A candidate applies from a public job link. No login: the link's secret is the only credential, and it only lets a visitor
 * add an application to the one requisition it belongs to. It reveals nothing about anyone else.
 */
export async function applyToJob(token: string, form: FormData): Promise<ApplyState> {
  const ip = await clientIp();
  if (ip) {
    const wait = await blockedMs([keyFor("jobApply", ip)]);
    if (wait > 0) return { ok: false, error: lockMessage(wait) };
    const locked = await hit("jobApply", ip);
    if (locked > 0) return { ok: false, error: lockMessage(locked) };
  }
  const pub = await loadPublicLink(token);
  if (!pub) return { ok: false, error: "This job link is no longer available." };

  const raw = Object.fromEntries(form);
  // A filled hidden field means a bot: say thanks and keep nothing.
  if (isBot(raw)) return { ok: true };

  const parsed = parseApplication(raw);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const key = String(form.get("resumeKey") ?? "");
  const name = String(form.get("resumeName") ?? "");
  if (!key) return { ok: false, error: "Please attach your resume (PDF or Word)." };
  return submitApplication(pub, parsed.value, key, name, ip);
}
