import { describe, expect, it } from "vitest";
import { checkEndpoint, encodeRfc3986, getResume, isPrivateAddress, listResumes, parseListXml, signRequest, type S3Config } from "./s3";

// The worked examples in AWS's own Signature Version 4 documentation for S3 (GET Object with a Range header, and GET bucket lifecycle).
const ACCESS = "AKIAIOSFODNN7EXAMPLE";
const SECRET = "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY";
const NOW = new Date("2013-05-24T00:00:00Z");

describe("signRequest", () => {
  it("matches AWS's GET Object example", () => {
    const h = signRequest({ method: "GET", url: new URL("https://examplebucket.s3.amazonaws.com/test.txt"), region: "us-east-1", accessKey: ACCESS, secretKey: SECRET, now: NOW, headers: { Range: "bytes=0-9" } });
    expect(h.Authorization).toBe(`AWS4-HMAC-SHA256 Credential=${ACCESS}/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41`);
    expect(h["x-amz-date"]).toBe("20130524T000000Z");
  });
  it("matches AWS's bucket lifecycle example (a query string)", () => {
    const h = signRequest({ method: "GET", url: new URL("https://examplebucket.s3.amazonaws.com/?lifecycle"), region: "us-east-1", accessKey: ACCESS, secretKey: SECRET, now: NOW });
    expect(h.Authorization).toContain("SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543");
  });
  it("encodes spaces and unicode in a key once", () => {
    expect(encodeRfc3986("a b/é.pdf", true)).toBe("a%20b/%C3%A9.pdf");
    expect(encodeRfc3986("a/b")).toBe("a%2Fb");
    const h = signRequest({ method: "GET", url: new URL("https://s3.example.com/bucket/CVs/Priya%20Nair.pdf"), region: "us-east-1", accessKey: ACCESS, secretKey: SECRET, now: NOW });
    expect(h.Authorization).toMatch(/Signature=[0-9a-f]{64}$/);
  });
});

describe("checkEndpoint", () => {
  it("accepts a public https address", () => {
    expect(checkEndpoint("https://s3.ap-south-1.amazonaws.com").ok).toBe(true);
    expect(checkEndpoint("https://abc123.r2.cloudflarestorage.com/").ok).toBe(true);
    expect(checkEndpoint("https://minio.client.co.in:9000").ok).toBe(true);
  });
  it.each([
    "http://s3.amazonaws.com", "ftp://x.example.com", "not a url", "https://user:pw@s3.amazonaws.com",
    "https://localhost:9000", "https://minio", "https://127.0.0.1", "https://10.0.0.5", "https://172.20.1.1", "https://192.168.1.10",
    "https://169.254.169.254", "https://[::1]", "https://[fd00::1]", "https://metadata.internal", "https://printer.local",
  ])("refuses %s", (u) => {
    expect(checkEndpoint(u).ok).toBe(false);
  });
  it("does not mistake a public address that starts with 172 or 192", () => {
    expect(checkEndpoint("https://172.32.0.1").ok).toBe(true);
    expect(checkEndpoint("https://192.169.0.1").ok).toBe(true);
  });
});

const LIST = `<?xml version="1.0"?><ListBucketResult><IsTruncated>true</IsTruncated><NextContinuationToken>tok&amp;1</NextContinuationToken>
<Contents><Key>cvs/</Key><Size>0</Size></Contents>
<Contents><Key>cvs/Priya &amp; Nair.pdf</Key><LastModified>2026-11-01T10:00:00.000Z</LastModified><Size>2048</Size></Contents>
<Contents><Key>cvs/notes.txt</Key><Size>10</Size></Contents>
<Contents><Key>cvs/ravi.docx</Key><Size>4096</Size></Contents></ListBucketResult>`;

describe("parseListXml", () => {
  it("reads keys, sizes and dates, skips folders, and returns the next-page token", () => {
    const r = parseListXml(LIST);
    expect(r.objects.map((o) => [o.key, o.size])).toEqual([["cvs/Priya & Nair.pdf", 2048], ["cvs/notes.txt", 10], ["cvs/ravi.docx", 4096]]);
    expect(r.objects[0]!.modified?.toISOString()).toBe("2026-11-01T10:00:00.000Z");
    expect(r.next).toBe("tok&1");
  });
  it("has no next token when the listing is complete", () => {
    expect(parseListXml("<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>")).toEqual({ objects: [], next: null });
  });
});

const cfg: S3Config = { endpoint: "https://s3.example.com", region: "us-east-1", bucket: "clientcvs", prefix: "cvs/", accessKey: ACCESS, secretKey: SECRET };
const pub = async () => ["93.184.216.34"];
const reply = (body: string, status = 200, headers: Record<string, string> = {}) => new Response(body, { status, headers });

describe("listResumes and getResume", () => {
  it("lists only PDF and Word files, sending a signed, path-style, no-redirect request", async () => {
    const seen: Array<{ url: string; init: RequestInit }> = [];
    const f = (async (url: URL, init: RequestInit) => {
      seen.push({ url: String(url), init });
      return reply(LIST.replace("<IsTruncated>true</IsTruncated>", "<IsTruncated>false</IsTruncated>"));
    }) as unknown as typeof fetch;
    const out = await listResumes(cfg, { fetchImpl: f, now: NOW, resolveHost: pub });
    expect(out.map((o) => o.key)).toEqual(["cvs/Priya & Nair.pdf", "cvs/ravi.docx"]);
    expect(seen[0]!.url).toBe("https://s3.example.com/clientcvs?list-type=2&max-keys=500&prefix=cvs%2F");
    expect(seen[0]!.init.redirect).toBe("manual");
    expect((seen[0]!.init.headers as Record<string, string>).Authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIA/);
  });
  it("turns a refusal into a plain message", async () => {
    const f = (async () => reply("<Error><Code>SignatureDoesNotMatch</Code></Error>", 403)) as unknown as typeof fetch;
    await expect(listResumes(cfg, { fetchImpl: f, resolveHost: pub })).rejects.toThrow(/refused the keys/);
    const g = (async () => reply("<Error><Code>NoSuchBucket</Code></Error>", 404)) as unknown as typeof fetch;
    await expect(listResumes(cfg, { fetchImpl: g, resolveHost: pub })).rejects.toThrow(/bucket was not found/);
    const h = (async () => reply("", 302)) as unknown as typeof fetch;
    await expect(listResumes(cfg, { fetchImpl: h, resolveHost: pub })).rejects.toThrow(/redirect/);
  });
  it("refuses an unsafe endpoint before any request", async () => {
    let called = false;
    const f = (async () => { called = true; return reply(""); }) as unknown as typeof fetch;
    await expect(listResumes({ ...cfg, endpoint: "https://10.0.0.1" }, { fetchImpl: f, resolveHost: pub })).rejects.toThrow(/private network/);
    expect(called).toBe(false);
  });
  it("downloads a file and refuses one that is too big, by header or by size", async () => {
    const ok = (async () => reply("PDFDATA")) as unknown as typeof fetch;
    expect((await getResume(cfg, "cvs/a.pdf", 100, { fetchImpl: ok, resolveHost: pub })).toString()).toBe("PDFDATA");
    const big = (async () => reply("x", 200, { "content-length": "999999999" })) as unknown as typeof fetch;
    await expect(getResume(cfg, "cvs/a.pdf", 1000, { fetchImpl: big, resolveHost: pub })).rejects.toThrow(/over/);
    const sneaky = (async () => reply("x".repeat(50))) as unknown as typeof fetch;
    await expect(getResume(cfg, "cvs/a.pdf", 10, { fetchImpl: sneaky, resolveHost: pub })).rejects.toThrow(/over/);
  });
});

describe("DNS rebinding guard", () => {
  it("refuses a public-looking name that resolves to a private address, before any request", async () => {
    let called = false;
    const f = (async () => { called = true; return reply(""); }) as unknown as typeof fetch;
    await expect(listResumes(cfg, { fetchImpl: f, resolveHost: async () => ["93.184.216.34", "10.1.2.3"] })).rejects.toThrow(/private network/);
    await expect(listResumes(cfg, { fetchImpl: f, resolveHost: async () => ["::ffff:169.254.169.254"] })).rejects.toThrow(/private network/);
    await expect(listResumes(cfg, { fetchImpl: f, resolveHost: async () => [] })).rejects.toThrow(/could not be found/);
    expect(called).toBe(false);
  });
  it("classifies addresses", () => {
    for (const a of ["127.0.0.1", "10.2.3.4", "169.254.169.254", "100.64.0.1", "::1", "fe80::1", "fd12::1", "::ffff:10.0.0.1", "224.0.0.1"]) expect(isPrivateAddress(a), a).toBe(true);
    for (const a of ["93.184.216.34", "8.8.8.8", "2606:4700:4700::1111", "172.32.0.1"]) expect(isPrivateAddress(a), a).toBe(false);
  });
});
