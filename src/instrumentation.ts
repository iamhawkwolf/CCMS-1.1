// Runs once when the server starts, and on every unhandled server error (T29.4).
import type { Instrumentation } from "next";

/** Logs settings problems at start-up so they show in the host's logs. Never stops the server: the health check reports them. */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production") return;
  const { checkEnv } = await import("@/lib/ops/env");
  for (const p of checkEnv(process.env, true)) console.warn(`[config] ${p.level.toUpperCase()} ${p.key}: ${p.message}`);
}

/**
 * Every unhandled error is written as one JSON line, and, if ERROR_WEBHOOK_URL is set, posted there (a Slack or Discord incoming webhook,
 * or your own endpoint). Only the error kind, a shortened message, the route and the reference are sent: no request body, no cookies,
 * no query string, and no user details. For full error tracking add Sentry (see docs/production-checklist.md).
 */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  const e = err as Error & { digest?: string };
  const path = request.path.split("?")[0] ?? "";
  const line = { kind: "server_error", name: e.name, message: String(e.message).slice(0, 300), digest: e.digest, route: context.routePath, method: request.method, path, at: new Date().toISOString() };
  console.error(JSON.stringify(line));
  const hook = process.env.ERROR_WEBHOOK_URL;
  if (!hook) return;
  try {
    // "text" is what Slack reads, "content" is what Discord reads; each ignores the other.
    const text = `Banyanroot error: ${line.name}: ${line.message} (${line.method} ${line.route ?? path}, ref ${line.digest ?? "none"})`;
    await fetch(hook, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, content: text.slice(0, 1900), ...line }), signal: AbortSignal.timeout(4000) });
  } catch { /* the alert failing must never break the request */ }
};
