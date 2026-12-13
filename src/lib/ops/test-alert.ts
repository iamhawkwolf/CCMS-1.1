/** Sends one clearly labelled test message to the error-alert webhook and says, in plain words, what happened. Never throws. */
export async function sendTestAlert(hook: string | undefined, f: typeof fetch = fetch): Promise<{ ok: boolean; message: string }> {
  const url = (hook ?? "").trim();
  if (!url) return { ok: false, message: "No alert address is set. Add ERROR_WEBHOOK_URL in Vercel (Production), then redeploy." };
  if (!/^https:\/\//i.test(url)) return { ok: false, message: "The alert address does not start with https://. Copy the webhook URL again." };
  const text = "Banyanroot test alert: this is only a test. If you can read it, error alerts reach this channel.";
  try {
    const res = await f(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, content: text }), signal: AbortSignal.timeout(5000) });
    if (res.ok) return { ok: true, message: "Test alert sent. Check your alerts channel." };
    if (res.status === 404) return { ok: false, message: "The alert service says that address does not exist (404). The webhook may have been deleted or the URL copied wrongly." };
    if (res.status === 401 || res.status === 403) return { ok: false, message: `The alert service refused it (${res.status}). The webhook address is not valid.` };
    return { ok: false, message: `The alert service answered ${res.status}, so the message was not delivered.` };
  } catch {
    return { ok: false, message: "Could not reach the alert service (timed out or no connection)." };
  }
}
