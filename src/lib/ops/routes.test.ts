// A safety net for the security pass (T29.7): every route handler must either check who is asking, or be one of the few that are
// public on purpose (and say why here). A new route that forgets to check fails this test, so it cannot ship by accident.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.join(process.cwd(), "src", "app");

function routes(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = path.join(dir, f);
    if (statSync(p).isDirectory()) routes(p, out);
    else if (f === "route.ts") out.push(p);
  }
  return out;
}

const rel = (p: string): string => path.relative(ROOT, p).split(path.sep).join("/");

/** Public on purpose. Each entry says what protects it instead. */
const PUBLIC: Record<string, string> = {
  "api/health/route.ts": "reveals only up or down; the detailed view needs CRON_SECRET",
  "api/logo/[consultancyId]/route.ts": "a consultancy's logo is shown on its public pages and emails",
  "d/[token]/route.ts": "secret link, expiring, revocable, rate limited",
  "v/[token]/route.ts": "secret link, expiring, revocable, rate limited",
  "inv/[token]/pdf/route.ts": "secret link, rate limited, drafts never shown",
  "ack/[token]/file/route.ts": "secret link, hashed and expiring, rate limited",
  "api/interviews/[token]/ics/route.ts": "signed token that names one interview, expiring",
  "api/offers/[token]/letter/route.ts": "signed token that names one offer, expiring",
  "api/j/upload/route.ts": "public job link: per-address attempt limit (blockedMs) and a link that can be revoked or expire",
  "p/[token]/pdf/route.ts": "signed token that names one share pack, expiring, revocable",
  "r/[token]/pdf/route.ts": "secret link, rate limited, unsent reports never shown",
  "api/cron/route.ts": "CRON_SECRET bearer",
  "api/email/webhook/route.ts": "provider signature",
  "api/whatsapp/webhook/route.ts": "provider signature and verify token",
  "api/razorpay/webhook/route.ts": "provider signature",
  "api/razorpay/billing-webhook/route.ts": "provider signature, with its own secret (customers' auto-debit, not their clients' payments)",
};

const SIGNED_IN = /getCtx\(|requireStaff\(|requireCan\(|requireClientUser\(|requireAdmin\(/;
// The query is scoped either here or inside a service function that is handed the signed-in user (`(db, ctx, ...)`).
const SCOPED = /clientScope|employeeScope|taskScope|consultancyId|getClientFor|ctx\.userId|ctx\.clientId|\(db, ctx|ctx,/;
/** Signed-in only, and returns nothing that belongs to anyone. */
const STATIC: Record<string, string> = { "app/employees/template/route.ts": "a fixed example CSV" };
const GUARD = /publicLinkGate|blockedMs|CRON_SECRET|signature|verify|timingSafeEqual|SECRET/i;

describe("route handlers", () => {
  const all = routes(ROOT);
  it("finds the routes", () => expect(all.length).toBeGreaterThan(15));

  for (const file of all) {
    const name = rel(file);
    const src = readFileSync(file, "utf8");
    if (PUBLIC[name]) {
      it(`${name} is public on purpose and has its own guard`, () => {
        if (name === "api/health/route.ts" || name === "api/logo/[consultancyId]/route.ts") return;
        expect(GUARD.test(src), `${name}: ${PUBLIC[name]}`).toBe(true);
      });
    } else {
      it(`${name} checks who is asking and stays inside their scope`, () => {
        expect(SIGNED_IN.test(src), `${name} does not check the signed-in user`).toBe(true);
        if (STATIC[name]) return;
        expect(SCOPED.test(src), `${name} does not appear to limit data to the user's consultancy or clients`).toBe(true);
      });
    }
  }

  it("lists no route that no longer exists", () => {
    const names = new Set(all.map(rel));
    for (const k of Object.keys(PUBLIC)) expect(names.has(k), `${k} is in the public list but missing`).toBe(true);
  });
});
