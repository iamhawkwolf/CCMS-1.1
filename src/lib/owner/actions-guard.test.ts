// Every owner server action must check the owner list before it does anything (T45). A new action that forgets fails here.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("owner server actions", () => {
  const src = readFileSync(path.join(process.cwd(), "src", "app", "owner", "actions.ts"), "utf8");
  const bodies = src.split(/^export async function /m).slice(1);
  it("finds the actions", () => expect(bodies.length).toBeGreaterThanOrEqual(7));
  for (const b of bodies) {
    const name = b.slice(0, b.indexOf("("));
    it(`${name} starts with the owner check`, () => {
      const first = b.split("\n").slice(1).find((l) => l.trim() !== "") ?? "";
      expect(first).toMatch(/await requireOwner\(\)/);
    });
  }
  it("every owner page checks too", () => {
    for (const f of ["page.tsx", "[id]/page.tsx", "layout.tsx"]) expect(readFileSync(path.join(process.cwd(), "src", "app", "owner", f), "utf8")).toMatch(/await requireOwner\(\)/);
  });
});
