import type { Client, PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";
import { defaultWindow, generateComplianceTasks, planRefresh, type ClientRegistrations, type GeneratedTask } from "@/lib/compliance/generate";
import { renewalTasks } from "@/lib/compliance/registrations";
import { loadRules } from "@/lib/compliance/rules-service";
import type { ComplianceRule } from "@/lib/compliance/rules";
import { istToday } from "@/lib/time";

export interface RefreshResult { created: number; updated: number }

type Slim = Pick<Client, "id" | "consultancyId" | "state" | "pfNumber" | "esiNumber" | "ptNumber" | "tan" | "lwfNumber">;

/** What the client has registered for, plus the reminder-type rules switched on for them. */
export async function registrationsOf(client: Slim, d: PrismaClient = db): Promise<ClientRegistrations> {
  const opt = await d.clientComplianceOption.findUnique({ where: { clientId: client.id } });
  return { id: client.id, state: client.state, pf: !!client.pfNumber, esi: !!client.esiNumber, pt: !!client.ptNumber, tds: !!client.tan, lwf: !!client.lwfNumber, bonus: !!opt?.bonus, minWage: !!opt?.minWage };
}

const describe = (g: GeneratedTask): string | null => g.description ?? (g.verified ? null : "Due date comes from a starter rule that has not been confirmed with your CA yet.");

/**
 * Brings a client's calendar in line with the rules: makes the filings of the next 3 months that do not exist yet, and moves
 * filings still to come when a rule changed their date or name. Filings already due or finished are never touched.
 * Safe to call repeatedly: sourceKey is unique.
 */
export async function refreshComplianceTasks(client: Slim, assigneeId: string | null, now = new Date(), rules?: readonly ComplianceRule[], d: PrismaClient = db): Promise<RefreshResult> {
  const { from, to } = defaultWindow(now);
  const today = istToday(now);
  const ruleSet = rules ?? (await loadRules(d));
  const regs = await registrationsOf(client, d);
  const licences = await d.clientRegistration.findMany({ where: { clientId: client.id }, select: { id: true, kind: true, number: true, expiresOn: true } });
  // Look a little further ahead than we create, so a rule that moves a date out of the window is still seen and the task moved.
  const reach = new Date(to.getTime() + 62 * 86_400_000);
  const generated = [...generateComplianceTasks(regs, from, reach, ruleSet), ...renewalTasks(client.id, licences, from, reach)];
  if (!generated.length) return { created: 0, updated: 0 };

  const existing = await d.task.findMany({ where: { clientId: client.id, sourceKey: { in: generated.map((g) => g.sourceKey) } }, select: { id: true, sourceKey: true, dueDate: true, title: true, status: true } });
  const plan = planRefresh(generated, existing, today);
  const create = plan.create.filter((g) => g.dueDate.getTime() <= to.getTime());

  let created = 0;
  if (create.length) {
    created = (await d.task.createMany({
      skipDuplicates: true,
      data: create.map((g) => ({
        consultancyId: client.consultancyId, clientId: client.id, title: g.title, description: describe(g), dueDate: g.dueDate, assigneeId,
        complianceKind: g.kind, period: g.period, sourceKey: g.sourceKey,
      })),
    })).count;
  }
  for (const u of plan.update) await d.task.update({ where: { id: u.id }, data: { dueDate: u.dueDate, title: u.title, escalatedAt: null } });
  return { created, updated: plan.update.length };
}

/** Creates (and brings up to date) the compliance tasks of a client. Returns how many new ones were made. */
export async function ensureComplianceTasks(client: Client, assigneeId: string | null, now = new Date(), rules?: readonly ComplianceRule[]): Promise<number> {
  return (await refreshComplianceTasks(client, assigneeId, now, rules)).created;
}
