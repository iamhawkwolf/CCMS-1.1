// Creates a new consultancy and a one-time link for its first admin to choose a password. No password passes
// through the terminal, and open sign-up (ALLOW_SIGNUP) can stay off.
//
//   npm run admin:create -- --consultancy "Acme HR Advisors" --name "Santhosh R" --email santhosh@acme.in
//   optional: --plan STARTER|GROWTH|PRO   (default STARTER)
//
// Run it against the database you want: DATABASE_URL comes from .env or the environment.
import "./_env";
import { db } from "../src/lib/db";
import { issueInvite } from "../src/lib/team/service";
import { INVITE_TTL_DAYS } from "../src/lib/team/invites";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const consultancy = arg("consultancy")?.trim();
  const name = arg("name")?.trim();
  const email = arg("email")?.trim().toLowerCase();
  const plan = (arg("plan") ?? "STARTER").toUpperCase();
  if (!consultancy || !name || !email) throw new Error('Usage: npm run admin:create -- --consultancy "Name" --name "Admin name" --email admin@example.com [--plan STARTER|GROWTH|PRO]');
  if (plan !== "STARTER" && plan !== "GROWTH" && plan !== "PRO") throw new Error("--plan must be STARTER, GROWTH or PRO");
  if (await db.user.findUnique({ where: { email }, select: { id: true } })) throw new Error(`${email} already has an account`);

  const c = await db.consultancy.create({ data: { name: consultancy, plan } });
  const res = await issueInvite(db, { consultancyId: c.id, plan, invitedById: null, email, name, role: "ADMIN" });
  if (!res.ok) {
    await db.consultancy.delete({ where: { id: c.id } }); // do not leave an empty consultancy behind
    throw new Error(res.error);
  }

  const base = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  console.log(`Created "${consultancy}" (${plan}).`);
  console.log(`Send this link to ${email}. It works once and expires in ${INVITE_TTL_DAYS} days:`);
  console.log(`${base}/invite/${res.token}`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(() => db.$disconnect());
