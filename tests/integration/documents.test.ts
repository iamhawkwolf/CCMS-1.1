import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { DiskStore } from "@/lib/storage";
import { createDocLink, createTemplate, ensureStarters, generateDocument, openDocLink, restoreVersion, saveTemplate } from "@/lib/docs/service";

const NOW = new Date("2026-12-05T10:00:00Z");
const later = (min: number) => new Date(NOW.getTime() + min * 60_000);

afterAll(async () => { await db.consultancy.deleteMany(); await db.$disconnect(); });
beforeEach(async () => { await db.consultancy.deleteMany(); });

async function seed() {
  const dir = await mkdtemp(path.join(tmpdir(), "docs-"));
  const store = new DiskStore(dir);
  const c = await db.consultancy.create({ data: { name: "Acme HR", address: "12 MG Road", contactEmail: "hr@acme.in" } });
  const u = await db.user.create({ data: { consultancyId: c.id, name: "Santhosh R", email: "s@acme.in", passwordHash: "x", role: "ADMIN" } });
  const client = await db.client.create({ data: { consultancyId: c.id, name: "Zenith Logistics", state: "KA", address: "Peenya, Bengaluru" } });
  return { dir, store, c, u, client, ctx: { consultancyId: c.id, userId: u.id } };
}

const offerValues = { "candidate.name": "Priya Nair", "candidate.address": "21 Lake View Road", "offer.designation": "Accountant", "offer.ctc": "1200000", "offer.joiningDate": "2027-01-04" };

describe("templates", () => {
  it("adds the starter set once, and never twice", async () => {
    const { c, u } = await seed();
    expect(await ensureStarters(db, c.id, u.id)).toBe(6);
    expect(await ensureStarters(db, c.id, u.id)).toBe(0);
    expect(await db.docTemplate.count({ where: { consultancyId: c.id } })).toBe(6);
  });

  it("keeps every version: unchanged text adds none, a change adds one, restoring copies forward", async () => {
    const { c, u } = await seed();
    const made = await createTemplate(db, c.id, u.id, { name: "My letter", kind: "OTHER", fromStarter: false });
    if (!made.ok) throw new Error("create failed");
    const v1 = await db.docTemplateVersion.findFirstOrThrow({ where: { templateId: made.id, version: 1 } });
    expect(await saveTemplate(db, c.id, u.id, made.id, { title: v1.title, body: v1.body })).toMatchObject({ ok: true, version: 1, changed: false });
    expect(await saveTemplate(db, c.id, u.id, made.id, { title: "New heading", body: v1.body })).toMatchObject({ ok: true, version: 2, changed: true });
    expect((await db.docTemplateVersion.findFirstOrThrow({ where: { templateId: made.id, version: 1 } })).title).toBe(v1.title); // old version untouched
    expect(await restoreVersion(db, c.id, u.id, made.id, 1)).toMatchObject({ ok: true, version: 3 });
    expect((await db.docTemplate.findUniqueOrThrow({ where: { id: made.id } })).currentVersion).toBe(3);
  });

  it("refuses bad syntax and duplicate names, and other consultancies' templates", async () => {
    const { c, u } = await seed();
    const made = await createTemplate(db, c.id, u.id, { name: "A", kind: "OTHER", fromStarter: false }).catch(() => null);
    expect(made).toMatchObject({ ok: false });
    const ok = await createTemplate(db, c.id, u.id, { name: "Letter", kind: "OTHER", fromStarter: false });
    if (!ok.ok) throw new Error("create failed");
    expect(await createTemplate(db, c.id, u.id, { name: "Letter", kind: "OTHER", fromStarter: false })).toMatchObject({ ok: false });
    expect(await saveTemplate(db, c.id, u.id, ok.id, { title: "T", body: "{{#if x.y}}\nnever closed" })).toMatchObject({ ok: false, issues: [{ line: 2 }] });
    const other = await db.consultancy.create({ data: { name: "Other" } });
    expect(await saveTemplate(db, other.id, u.id, ok.id, { title: "T", body: "x" })).toMatchObject({ ok: false });
  });
});

describe("generateDocument", () => {
  it("makes a PDF, stores it privately by key, and remembers the version and values", async () => {
    const { c, u, client, ctx, store, dir } = await seed();
    await ensureStarters(db, c.id, u.id);
    const tpl = await db.docTemplate.findFirstOrThrow({ where: { consultancyId: c.id, kind: "OFFER" } });
    const res = await generateDocument(db, ctx, { clientId: client.id, templateId: tpl.id, values: offerValues, now: NOW, store });
    if (!res.ok) throw new Error(JSON.stringify(res));
    const doc = await db.generatedDoc.findUniqueOrThrow({ where: { id: res.id }, include: { version: true } });
    expect(doc.version.version).toBe(1);
    expect(doc.fileKey).toBe(`documents/${c.id}/${res.id}.pdf`);
    expect((doc.values as Record<string, string>)["offer.ctc"]).toBe("1200000");
    expect(doc.title).toBe("Offer of Employment");
    const bytes = await store.get(doc.fileKey);
    expect(bytes && Buffer.from(bytes.subarray(0, 5)).toString()).toBe("%PDF-");
    await rm(dir, { recursive: true, force: true });
  });

  it("names missing or malformed required fields instead of making a half-empty letter", async () => {
    const { c, u, client, ctx, store, dir } = await seed();
    await ensureStarters(db, c.id, u.id);
    const tpl = await db.docTemplate.findFirstOrThrow({ where: { consultancyId: c.id, kind: "OFFER" } });
    const res = await generateDocument(db, ctx, { clientId: client.id, templateId: tpl.id, values: { ...offerValues, "offer.ctc": "lots", "candidate.name": "" }, now: NOW, store });
    expect(res).toMatchObject({ ok: false, errors: { "offer.ctc": expect.any(String), "candidate.name": expect.any(String) } });
    expect(await db.generatedDoc.count()).toBe(0);
    await rm(dir, { recursive: true, force: true });
  });

  it("an old letter keeps the version it used after the template is edited", async () => {
    const { c, u, client, ctx, store, dir } = await seed();
    await ensureStarters(db, c.id, u.id);
    const tpl = await db.docTemplate.findFirstOrThrow({ where: { consultancyId: c.id, kind: "OFFER" }, include: { versions: true } });
    const first = await generateDocument(db, ctx, { clientId: client.id, templateId: tpl.id, values: offerValues, now: NOW, store });
    if (!first.ok) throw new Error("first failed");
    const v1 = tpl.versions[0]!;
    expect(await saveTemplate(db, c.id, u.id, tpl.id, { title: "Revised Offer", body: v1.body })).toMatchObject({ ok: true, version: 2 });
    const second = await generateDocument(db, ctx, { clientId: client.id, templateId: tpl.id, values: offerValues, now: later(5), store });
    if (!second.ok) throw new Error("second failed");
    const [a, b] = await Promise.all([db.generatedDoc.findUniqueOrThrow({ where: { id: first.id }, include: { version: true } }), db.generatedDoc.findUniqueOrThrow({ where: { id: second.id }, include: { version: true } })]);
    expect([a.version.version, a.title]).toEqual([1, "Offer of Employment"]);
    expect([b.version.version, b.title]).toEqual([2, "Revised Offer"]);
    await rm(dir, { recursive: true, force: true });
  });

  it("will not use another consultancy's client, or an archived template", async () => {
    const { c, u, client, ctx, store, dir } = await seed();
    await ensureStarters(db, c.id, u.id);
    const tpl = await db.docTemplate.findFirstOrThrow({ where: { consultancyId: c.id, kind: "OFFER" } });
    const other = await db.consultancy.create({ data: { name: "Other" } });
    expect(await generateDocument(db, { consultancyId: other.id, userId: u.id }, { clientId: client.id, templateId: tpl.id, values: offerValues, store })).toMatchObject({ ok: false });
    await db.docTemplate.update({ where: { id: tpl.id }, data: { archivedAt: NOW } });
    expect(await generateDocument(db, ctx, { clientId: client.id, templateId: tpl.id, values: offerValues, store })).toMatchObject({ ok: false });
    await rm(dir, { recursive: true, force: true });
  });
});

describe("links", () => {
  it("open until they expire or are revoked, count each open, and are stored only as a hash", async () => {
    const { c, u, client, ctx, store, dir } = await seed();
    await ensureStarters(db, c.id, u.id);
    const tpl = await db.docTemplate.findFirstOrThrow({ where: { consultancyId: c.id, kind: "OFFER" } });
    const gen = await generateDocument(db, ctx, { clientId: client.id, templateId: tpl.id, values: offerValues, now: NOW, store });
    if (!gen.ok) throw new Error("failed");
    expect(await createDocLink(db, ctx, gen.id, 5, NOW)).toMatchObject({ ok: false }); // only 1, 7 or 30 days
    const link = await createDocLink(db, ctx, gen.id, 1, NOW);
    if (!link.ok) throw new Error("link failed");
    expect((await db.docLink.findFirstOrThrow()).tokenHash).not.toContain(link.token);
    expect(await openDocLink(db, link.token, later(60))).not.toBeNull();
    expect(await openDocLink(db, link.token, later(120))).not.toBeNull();
    expect((await db.docLink.findFirstOrThrow()).viewCount).toBe(2);
    expect(await openDocLink(db, "nonsense", later(1))).toBeNull();
    expect(await openDocLink(db, link.token, later(24 * 60 + 1))).toBeNull(); // expired
    const fresh = await createDocLink(db, ctx, gen.id, 7, NOW);
    if (!fresh.ok) throw new Error("link failed");
    await db.docLink.updateMany({ data: { revokedAt: NOW } });
    expect(await openDocLink(db, fresh.token, later(5))).toBeNull(); // withdrawn
    await rm(dir, { recursive: true, force: true });
  });
});
