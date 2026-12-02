import { describe, expect, it } from "vitest";
import { DEFAULT_FILTER, buildWhere, cleanViewName, orderByFor, parseListQuery, serializeListQuery, type ListFilter } from "./list";

const now = new Date("2026-12-10T06:00:00Z");
const scope = { clientIds: ["c1", "c2"], meId: "me1" };

describe("parseListQuery", () => {
  it("defaults to active requisitions, newest first", () => {
    expect(parseListQuery({})).toEqual(DEFAULT_FILTER);
  });
  it("ignores anything unknown or malformed instead of failing", () => {
    expect(parseListQuery({ status: "DROP TABLE", sort: "random", age: "ancient", owner: "a b!", client: "../x", overdue: "yes" })).toEqual(DEFAULT_FILTER);
  });
  it("takes the first value when a key is repeated", () => {
    expect(parseListQuery({ status: ["CLOSED", "OPEN"] }).status).toBe("CLOSED");
  });
  it("round-trips through the address bar", () => {
    const f: ListFilter = { client: "c1", status: "ON_HOLD", owner: "me", age: "30to59", overdue: true, sort: "deadline" };
    expect(parseListQuery(Object.fromEntries(new URLSearchParams(serializeListQuery(f))))).toEqual(f);
    expect(serializeListQuery(DEFAULT_FILTER)).toBe("");
  });
});

describe("buildWhere", () => {
  it("never leaves the clients the person may see", () => {
    expect(buildWhere(DEFAULT_FILTER, scope, now).clientId).toEqual({ in: ["c1", "c2"] });
    expect(buildWhere({ ...DEFAULT_FILTER, client: "c2" }, scope, now).clientId).toBe("c2");
    // A client id from the address bar that is not in scope falls back to the full scope, never to that client.
    expect(buildWhere({ ...DEFAULT_FILTER, client: "someone-elses" }, scope, now).clientId).toEqual({ in: ["c1", "c2"] });
  });
  it("active means open and on hold; all adds no status condition", () => {
    expect(buildWhere(DEFAULT_FILTER, scope, now).AND).toEqual([{ status: { in: ["OPEN", "ON_HOLD"] } }]);
    expect(buildWhere({ ...DEFAULT_FILTER, status: "all" }, scope, now).AND).toBeUndefined();
    expect(buildWhere({ ...DEFAULT_FILTER, status: "CANCELLED" }, scope, now).AND).toEqual([{ status: "CANCELLED" }]);
  });
  it("owner: me, nobody yet, or a named person", () => {
    const where = (owner: string) => buildWhere({ ...DEFAULT_FILTER, status: "all", owner }, scope, now).AND;
    expect(where("me")).toEqual([{ ownerId: "me1" }]);
    expect(where("none")).toEqual([{ ownerId: null }]);
    expect(where("u9")).toEqual([{ ownerId: "u9" }]);
  });
  it("ageing limits to active requisitions created inside the band's window", () => {
    const and = buildWhere({ ...DEFAULT_FILTER, status: "all", age: "30to59" }, scope, now).AND as Array<{ status: unknown; createdAt: { gte: Date; lt: Date } }>;
    expect(and).toHaveLength(1);
    expect(and[0]!.status).toEqual({ in: ["OPEN", "ON_HOLD"] });
    // 30 to 59 days old on 10 Dec (IST): created from 12 Oct up to the end of 10 Nov.
    expect(and[0]!.createdAt.gte.getTime()).toBeLessThan(new Date("2026-10-11T18:30:01Z").getTime());
    expect(and[0]!.createdAt.gte.toISOString()).toBe("2026-10-11T18:30:00.000Z");
    expect(and[0]!.createdAt.lt.toISOString()).toBe("2026-11-10T18:30:00.000Z");
  });
  it("the oldest band has no lower limit", () => {
    const and = buildWhere({ ...DEFAULT_FILTER, status: "all", age: "60plus" }, scope, now).AND as Array<{ createdAt: Record<string, unknown> }>;
    expect(Object.keys(and[0]!.createdAt)).toEqual(["lt"]);
  });
  it("overdue means open with a deadline before today in India", () => {
    const and = buildWhere({ ...DEFAULT_FILTER, status: "all", overdue: true }, scope, now).AND as Array<{ status: string; deadline: { lt: Date } }>;
    expect(and[0]!.status).toBe("OPEN");
    expect(and[0]!.deadline.lt.toISOString()).toBe("2026-12-10T00:00:00.000Z");
  });
});

describe("orderByFor", () => {
  it("puts requisitions without a deadline last when sorting by deadline", () => {
    expect(orderByFor("deadline")[0]).toEqual({ deadline: { sort: "asc", nulls: "last" } });
  });
  it("sorts urgent first", () => {
    expect(orderByFor("priority")[0]).toEqual({ priority: "desc" });
  });
  it("oldest first is by creation date", () => {
    expect(orderByFor("oldest")).toEqual([{ createdAt: "asc" }]);
  });
});

describe("cleanViewName", () => {
  it("trims and bounds a name, and refuses an empty one", () => {
    expect(cleanViewName("  My   open   roles ")).toBe("My open roles");
    expect(cleanViewName("x")).toBeNull();
    expect(cleanViewName("   ")).toBeNull();
    expect(cleanViewName("y".repeat(100))).toHaveLength(40);
  });
});
