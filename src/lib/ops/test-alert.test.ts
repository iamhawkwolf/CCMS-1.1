import { describe, expect, it } from "vitest";
import { sendTestAlert } from "./test-alert";

const reply = (status: number) => (async () => new Response("", { status })) as unknown as typeof fetch;

describe("sendTestAlert", () => {
  it("says so when no address is set", async () => { const r = await sendTestAlert(undefined); expect(r.ok).toBe(false); expect(r.message).toMatch(/ERROR_WEBHOOK_URL/); });
  it("rejects an address that is not https", async () => { expect((await sendTestAlert("http://x.test/a", reply(200))).ok).toBe(false); });
  it("reports success on 2xx and posts both text and content", async () => {
    let body = "";
    const f = (async (_u: string, init: RequestInit) => { body = String(init.body); return new Response(null, { status: 204 }); }) as unknown as typeof fetch;
    const r = await sendTestAlert("https://hook.test/a", f);
    expect(r.ok).toBe(true);
    expect(JSON.parse(body)).toMatchObject({ text: expect.any(String), content: expect.any(String) });
  });
  it("explains a 404", async () => { expect((await sendTestAlert("https://hook.test/a", reply(404))).message).toMatch(/404/); });
  it("explains a refusal and other codes", async () => {
    expect((await sendTestAlert("https://hook.test/a", reply(401))).message).toMatch(/refused/);
    expect((await sendTestAlert("https://hook.test/a", reply(500))).message).toMatch(/500/);
  });
  it("never throws when the network fails", async () => {
    const f = (async () => { throw new Error("down"); }) as unknown as typeof fetch;
    expect((await sendTestAlert("https://hook.test/a", f)).ok).toBe(false);
  });
});
