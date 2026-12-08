// T45: the one place Banyanroot talks to Razorpay Subscriptions. Server code only: it reads the secret key from the environment and
// is never imported by a component. Nothing here logs a key, a header or a response body; errors carry only Razorpay's own message.
// No card or UPI details ever pass through us: the customer authorises on Razorpay's hosted page.
import { razorpayConfig, type RazorpayConfig } from "@/lib/invoicing/rules";
import type { Plan } from "@prisma/client";
import { PLAN_LABEL, planAmountPaise } from "./rules";

const BASE = "https://api.razorpay.com/v1";

export type RzpResult<T> = { ok: true; value: T } | { ok: false; error: string };
export interface RzpOpts { fetchImpl?: typeof fetch; env?: Record<string, string | undefined> }

export const razorpayReady = (env: Record<string, string | undefined> = process.env): boolean => razorpayConfig(env) !== null;

async function call<T>(path: string, method: "POST" | "PATCH" | "GET", payload: unknown, opts: RzpOpts): Promise<RzpResult<T>> {
  const cfg: RazorpayConfig | null = razorpayConfig(opts.env ?? process.env);
  if (!cfg) return { ok: false, error: "Razorpay is not set up" };
  const f = opts.fetchImpl ?? fetch;
  const res = await f(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Basic ${Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString("base64")}`, "Content-Type": "application/json" },
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  }).catch(() => null);
  if (!res) return { ok: false, error: "Could not reach Razorpay. Try again in a minute." };
  const body = (await res.json().catch(() => null)) as (T & { error?: { description?: string } }) | null;
  if (!res.ok || !body) return { ok: false, error: `Razorpay said: ${body?.error?.description ?? `error ${res.status}`}` };
  return { ok: true, value: body };
}

/** The body for a monthly Razorpay plan. */
export const planRequest = (plan: Plan) => ({
  period: "monthly" as const,
  interval: 1,
  item: { name: `Banyanroot ${PLAN_LABEL[plan]}`, amount: planAmountPaise(plan), currency: "INR" as const, description: `Banyanroot ${PLAN_LABEL[plan]}, monthly` },
  notes: { plan },
});

export async function createPlan(plan: Plan, opts: RzpOpts = {}): Promise<RzpResult<{ id: string }>> {
  return call<{ id: string }>("/plans", "POST", planRequest(plan), opts);
}

/**
 * A subscription that charges every month until cancelled (a large count, as Razorpay requires one). The customer opens `short_url`
 * to authorise the UPI AutoPay or card mandate; the first charge happens then.
 */
export const subscriptionRequest = (razorpayPlanId: string, consultancyId: string, plan: Plan, email: string | null) => ({
  plan_id: razorpayPlanId,
  total_count: 120,
  quantity: 1,
  customer_notify: 0 as const,
  notes: { consultancyId, plan },
  ...(email ? { notify_info: { notify_email: email } } : {}),
});

export async function createSubscription(razorpayPlanId: string, consultancyId: string, plan: Plan, email: string | null, opts: RzpOpts = {}): Promise<RzpResult<{ id: string; short_url?: string; status?: string }>> {
  return call("/subscriptions", "POST", subscriptionRequest(razorpayPlanId, consultancyId, plan, email), opts);
}

/** Stops future charges. Today's period stays paid. */
export async function cancelSubscription(subscriptionId: string, opts: RzpOpts = {}): Promise<RzpResult<{ id: string; status?: string }>> {
  return call(`/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`, "POST", { cancel_at_cycle_end: 0 }, opts);
}

/** Moves a live subscription to another plan from the next cycle. Razorpay may refuse for some mandates; the message says why. */
export async function changeSubscriptionPlan(subscriptionId: string, razorpayPlanId: string, opts: RzpOpts = {}): Promise<RzpResult<{ id: string; status?: string }>> {
  return call(`/subscriptions/${encodeURIComponent(subscriptionId)}`, "PATCH", { plan_id: razorpayPlanId, schedule_change_at: "cycle_end", quantity: 1 }, opts);
}
