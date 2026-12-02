// T5.6: the requisition list's filters and sort, read from and written to the address bar, so a saved view is just a query string.
import type { Prisma, RequisitionStatus } from "@prisma/client";
import { istToday } from "@/lib/time";
import { ACTIVE_STATUSES, STATUSES, bandByKey, bandWindow } from "./rules";

export const SORTS = ["newest", "oldest", "deadline", "priority", "title"] as const;
export type Sort = (typeof SORTS)[number];
export const SORT_LABEL: Record<Sort, string> = { newest: "Newest first", oldest: "Oldest first (most aged)", deadline: "Deadline, soonest first", priority: "Priority, urgent first", title: "Role A to Z" };

export interface ListFilter {
  /** A client id, or null for every client you can see. */
  client: string | null;
  /** "active" = open and on hold, "all" = everything, otherwise one status. */
  status: "active" | "all" | RequisitionStatus;
  /** "any", "me", "none" (no recruiter yet) or a user id. */
  owner: string;
  /** "any" or an age band key (see AGE_BANDS). */
  age: string;
  overdue: boolean;
  sort: Sort;
}

export const DEFAULT_FILTER: ListFilter = { client: null, status: "active", owner: "any", age: "any", overdue: false, sort: "newest" };

type Params = Record<string, string | string[] | undefined>;
const one = (p: Params, k: string): string => {
  const v = p[k];
  return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
};
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Anything unknown or malformed falls back to the default, so a stale link or hand-edited address never errors. */
export function parseListQuery(p: Params): ListFilter {
  const status = one(p, "status");
  const owner = one(p, "owner");
  const sort = one(p, "sort");
  const age = one(p, "age");
  const client = one(p, "client");
  return {
    client: ID.test(client) ? client : null,
    status: status === "all" || status === "active" || (STATUSES as readonly string[]).includes(status) ? (status as ListFilter["status"]) : DEFAULT_FILTER.status,
    owner: owner === "me" || owner === "none" || ID.test(owner) ? owner : "any",
    age: bandByKey(age) ? age : "any",
    overdue: one(p, "overdue") === "1",
    sort: (SORTS as readonly string[]).includes(sort) ? (sort as Sort) : DEFAULT_FILTER.sort,
  };
}

/** Only what differs from the default, so links stay short. Parse and serialize round-trip. */
export function serializeListQuery(f: ListFilter): string {
  const q = new URLSearchParams();
  if (f.client) q.set("client", f.client);
  if (f.status !== DEFAULT_FILTER.status) q.set("status", f.status);
  if (f.owner !== "any") q.set("owner", f.owner);
  if (f.age !== "any") q.set("age", f.age);
  if (f.overdue) q.set("overdue", "1");
  if (f.sort !== DEFAULT_FILTER.sort) q.set("sort", f.sort);
  return q.toString();
}

/**
 * The database filter. `clientIds` is the tenant boundary (clients this person may see, with the tracker switched on);
 * the filter can only narrow it, never widen it.
 */
export function buildWhere(f: ListFilter, scope: { clientIds: string[]; meId: string }, now: Date): Prisma.RequisitionWhereInput {
  const and: Prisma.RequisitionWhereInput[] = [];

  if (f.status === "active") and.push({ status: { in: [...ACTIVE_STATUSES] } });
  else if (f.status !== "all") and.push({ status: f.status });

  if (f.owner === "me") and.push({ ownerId: scope.meId });
  else if (f.owner === "none") and.push({ ownerId: null });
  else if (f.owner !== "any") and.push({ ownerId: f.owner });

  // Ageing only means something while the requisition is being worked.
  const band = f.age === "any" ? undefined : bandByKey(f.age);
  if (band) {
    const w = bandWindow(band, now);
    and.push({ status: { in: [...ACTIVE_STATUSES] }, createdAt: { ...(w.from ? { gte: w.from } : {}), lt: w.before } });
  }

  if (f.overdue) and.push({ status: "OPEN", deadline: { lt: istToday(now) } });

  return { clientId: f.client && scope.clientIds.includes(f.client) ? f.client : { in: scope.clientIds }, ...(and.length ? { AND: and } : {}) };
}

export function orderByFor(sort: Sort): Prisma.RequisitionOrderByWithRelationInput[] {
  switch (sort) {
    case "oldest":
      return [{ createdAt: "asc" }];
    case "deadline":
      return [{ deadline: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }];
    case "priority":
      return [{ priority: "desc" }, { createdAt: "asc" }];
    case "title":
      return [{ title: "asc" }];
    default:
      return [{ createdAt: "desc" }];
  }
}

/** A view name a person typed, trimmed and bounded. */
export const MAX_VIEWS_PER_USER = 20;
export function cleanViewName(name: string): string | null {
  const n = name.trim().replace(/\s+/g, " ").slice(0, 40);
  return n.length >= 2 ? n : null;
}
