// The database side of the delivery decision (T25.4, T25.5): who the recipient is, what they chose, and whether they unsubscribed.
import type { Role } from "@prisma/client";
import { db } from "@/lib/db";
import { toWhatsAppNumber } from "@/lib/whatsapp/phone";
import { DEFAULT_PREFS, type PrefInput } from "@/lib/portal/prefs";
import { decide, type Decision } from "./rules";
import { normaliseEmail } from "./optout";

interface Person { role: Role; prefs: PrefInput | null }

/** Remembers lookups for one delivery run, so a batch of messages to the same people costs one query each. */
export class GateCache {
  private people = new Map<string, Person | null>();
  private optouts = new Map<string, boolean>();

  async person(channel: "EMAIL" | "WHATSAPP", to: string): Promise<Person | null> {
    const key = `${channel}:${to}`;
    if (this.people.has(key)) return this.people.get(key)!;
    let u: { role: Role; phone: string | null; notificationPref: { emailOn: boolean; whatsappOn: boolean; inAppOn: boolean; quietStart: number | null; quietEnd: number | null; mutedTemplates: string[] } | null } | null = null;
    const select = { role: true, phone: true, active: true, notificationPref: true } as const;
    if (channel === "EMAIL") u = await db.user.findUnique({ where: { email: normaliseEmail(to) }, select });
    else {
      const tail = to.slice(-10);
      const found = await db.user.findMany({ where: { phone: { endsWith: tail } }, select, take: 5 });
      u = found.find((x) => toWhatsAppNumber(x.phone) === to) ?? null;
    }
    const p = u ? { role: u.role, prefs: u.notificationPref ? { ...DEFAULT_PREFS, ...u.notificationPref } : null } : null;
    this.people.set(key, p);
    return p;
  }

  async unsubscribed(email: string): Promise<boolean> {
    const e = normaliseEmail(email);
    if (!this.optouts.has(e)) this.optouts.set(e, !!(await db.emailOptOut.findUnique({ where: { email: e }, select: { email: true } })));
    return this.optouts.get(e)!;
  }
}

export interface Gate { decision: Decision; /** Add an unsubscribe link: the recipient is not consultancy staff. */ unsubscribeLink: boolean }

export async function gateFor(row: { channel: "EMAIL" | "WHATSAPP"; to: string; template: string }, now: Date, cache: GateCache): Promise<Gate> {
  const [person, optedOut] = await Promise.all([cache.person(row.channel, row.to), row.channel === "EMAIL" ? cache.unsubscribed(row.to) : Promise.resolve(false)]);
  return { decision: decide({ channel: row.channel, template: row.template, prefs: person?.prefs ?? null, optedOut, now }), unsubscribeLink: row.channel === "EMAIL" && (!person || person.role === "CLIENT_USER") };
}

/** In-app notices follow the same switch as the rest: someone who turned the bell off gets none stored. */
export async function inAppAllowed(userId: string): Promise<boolean> {
  const p = await db.notificationPref.findUnique({ where: { userId }, select: { inAppOn: true } });
  return p ? p.inAppOn : true;
}
