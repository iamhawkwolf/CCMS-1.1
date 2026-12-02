import { describe, expect, it } from "vitest";
import { ACTION_ROLES, PERMISSION_TABLE, can, type Action } from "./permissions";

describe("permissions", () => {
  it("only admins manage the team, clients, assignments and settings", () => {
    for (const action of Object.keys(ACTION_ROLES) as Action[]) {
      expect(can("ADMIN", action)).toBe(true);
      expect(can("CONSULTANT", action)).toBe(false);
      expect(can("CLIENT_USER", action)).toBe(false);
    }
  });

  it("the display table has a row for each of the three roles", () => {
    expect(PERMISSION_TABLE.length).toBeGreaterThan(0);
    for (const r of PERMISSION_TABLE) expect([r.what, r.admin, r.consultant, r.client].every((v) => v.length > 0)).toBe(true);
  });
});
