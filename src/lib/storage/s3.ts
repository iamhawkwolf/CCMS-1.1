// T7.4: reading resumes from a client's own S3-compatible bucket (AWS S3, MinIO, Cloudflare R2...). Path-style requests
// signed with AWS Signature V4; no SDK. Read-only: we list a folder and download files, nothing is written or deleted there.
import { createHash, createHmac } from "node:crypto";
import { lookup } from "node:dns/promises";

export interface S3Config { endpoint: string; region: string; bucket: string; prefix: string; accessKey: string; secretKey: string }
export interface S3Object { key: string; size: number; modified: Date | null }

const sha256 = (data: string | Buffer): string => createHash("sha256").update(data).digest("hex");
const hmac = (key: Buffer | string, data: string): Buffer => createHmac("sha256", key).update(data).digest();
export const EMPTY_HASH = sha256("");

/** RFC 3986 encoding as AWS wants it: everything except A-Z a-z 0-9 - _ . ~ is percent-encoded. "/" is kept in paths. */
export const encodeRfc3986 = (s: string, keepSlash = false): string =>
  [...s].map((ch) => (/[A-Za-z0-9\-_.~]/.test(ch) || (keepSlash && ch === "/") ? ch : [...Buffer.from(ch)].map((b) => `%${b.toString(16).toUpperCase().padStart(2, "0")}`).join(""))).join("");

// ---- Endpoint safety ------------------------------------------------------------------------------------------

/**
 * Our server will call whatever address an admin types, so it must not be pointed at the server's own network. Only https, no
 * credentials in the address, and no localhost, private, link-local or metadata addresses. (A hostname that later resolves to a
 * private address is not caught here; the call is also made without following redirects.)
 */
const PRIVATE_MSG = "That address points inside a private network, so we will not connect to it.";

/** True for loopback, private, link-local, carrier-grade NAT, multicast and metadata addresses (IPv4 or IPv6). */
export function isPrivateAddress(addr: string): boolean {
  const host = addr.toLowerCase().replace(/^\[|\]$/g, "");
  const v4 = /^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  return host.includes(":") && (host === "::1" || host === "::" || /^f[cd]/.test(host) || /^fe[89ab]/.test(host) || host.startsWith("::ffff") || host.startsWith("ff"));
}

/** Resolve the name now and refuse if any answer is a private address (stops a public-looking name that points inside). */
export async function assertPublicHost(hostname: string, resolve: (h: string) => Promise<string[]> = async (h) => (await lookup(h, { all: true })).map((a) => a.address)): Promise<void> {
  const host = hostname.replace(/^\[|\]$/g, "");
  const addrs = /^[\d.]+$|:/.test(host) ? [host] : await resolve(host).catch(() => [] as string[]);
  if (addrs.length === 0) throw new Error("The storage address could not be found. Check the endpoint.");
  if (addrs.some(isPrivateAddress)) throw new Error(PRIVATE_MSG);
}

export function checkEndpoint(raw: string):{ ok: true; url: URL } | { ok: false; error: string } {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return { ok: false, error: "The endpoint is not a valid address. It looks like https://s3.ap-south-1.amazonaws.com" };
  }
  if (u.protocol !== "https:") return { ok: false, error: "The endpoint must start with https://" };
  if (u.username || u.password) return { ok: false, error: "Do not put a user name or password in the endpoint." };
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || (!host.includes(".") && !host.includes(":"))) return { ok: false, error: PRIVATE_MSG };
  if (isPrivateAddress(host)) return { ok: false, error: PRIVATE_MSG };
  return { ok: true, url: u };
}

// ---- Signing -----------------------------------------------------------------------------------------------

const amzDate = (now: Date): string => now.toISOString().replace(/[-:]|\.\d{3}/g, "");

export interface SignInput { method: string; url: URL; region: string; accessKey: string; secretKey: string; now: Date; headers?: Record<string, string>; payloadHash?: string }

/** The headers to send: host, x-amz-date, x-amz-content-sha256 and Authorization (plus any extra signed headers given). */
export function signRequest(i: SignInput): Record<string, string> {
  const payloadHash = i.payloadHash ?? EMPTY_HASH;
  const date = amzDate(i.now);
  const day = date.slice(0, 8);
  const headers: Record<string, string> = { ...Object.fromEntries(Object.entries(i.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v.trim()])), host: i.url.host, "x-amz-content-sha256": payloadHash, "x-amz-date": date };
  const names = Object.keys(headers).sort();
  const canonicalHeaders = names.map((n) => `${n}:${headers[n]}\n`).join("");
  const query = [...i.url.searchParams.entries()].map(([k, v]) => [encodeRfc3986(k), encodeRfc3986(v)] as const).sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : a[0] < b[0] ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join("&");
  // S3 paths are encoded once. new URL() has already percent-encoded the path, so decode and encode with our own rules.
  const path = encodeRfc3986(decodeURIComponent(i.url.pathname), true) || "/";
  const canonical = [i.method, path, query, canonicalHeaders, names.join(";"), payloadHash].join("\n");
  const scope = `${day}/${i.region}/s3/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", date, scope, sha256(canonical)].join("\n");
  const kSigning = hmac(hmac(hmac(hmac(`AWS4${i.secretKey}`, day), i.region), "s3"), "aws4_request");
  const signature = createHmac("sha256", kSigning).update(toSign).digest("hex");
  return { ...headers, Authorization: `AWS4-HMAC-SHA256 Credential=${i.accessKey}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}` };
}

// ---- Requests --------------------------------------------------------------------------------------------

const objectUrl = (c: S3Config, key?: string, query?: Record<string, string>): URL => {
  const base = checkEndpoint(c.endpoint);
  if (!base.ok) throw new Error(base.error);
  const u = new URL(base.url.origin);
  u.pathname = `/${c.bucket}${key ? `/${key}` : ""}`.replace(/\/{2,}/g, "/");
  for (const [k, v] of Object.entries(query ?? {})) u.searchParams.set(k, v);
  return u;
};

export interface CallOpts { fetchImpl?: typeof fetch; now?: Date; resolveHost?: (h: string) => Promise<string[]> }

async function call(c: S3Config, url: URL, o: CallOpts): Promise<Response> {
  await assertPublicHost(url.hostname, o.resolveHost);
  const fetchImpl = o.fetchImpl ?? fetch;
  const now = o.now ?? new Date();
  const headers = signRequest({ method: "GET", url, region: c.region, accessKey: c.accessKey, secretKey: c.secretKey, now });
  // Never follow a redirect: it could lead somewhere the endpoint check did not see.
  return fetchImpl(url, { method: "GET", headers, redirect: "manual", signal: AbortSignal.timeout(20_000) });
}

const decodeXml = (s: string): string => s.replace(/&(lt|gt|amp|quot|apos);/g, (_, e: string) => ({ lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" })[e]!);

/** Files from a ListObjectsV2 reply, and the token for the next page if it was cut short. */
export function parseListXml(xml: string): { objects: S3Object[]; next: string | null } {
  const objects = [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)].map((m) => {
    const body = m[1]!;
    const get = (tag: string) => new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(body)?.[1];
    const mod = get("LastModified");
    return { key: decodeXml(get("Key") ?? ""), size: Number(get("Size") ?? 0), modified: mod ? new Date(mod) : null };
  });
  const truncated = /<IsTruncated>true<\/IsTruncated>/.test(xml);
  const next = truncated ? (/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(xml)?.[1] ?? null) : null;
  return { objects: objects.filter((o) => o.key && !o.key.endsWith("/")), next: next ? decodeXml(next) : null };
}

const explain = async (res: Response): Promise<string> => {
  const body = (await res.text().catch(() => "")).slice(0, 400);
  const code = /<Code>([^<]+)<\/Code>/.exec(body)?.[1];
  if (res.status >= 300 && res.status < 400) return "The storage server tried to redirect us. Check the endpoint and region.";
  if (res.status === 403 || code === "AccessDenied" || code === "SignatureDoesNotMatch" || code === "InvalidAccessKeyId") return `The storage server refused the keys${code ? ` (${code})` : ""}. Check the access key, secret and region.`;
  if (res.status === 404 || code === "NoSuchBucket") return "The bucket was not found. Check its name and the endpoint.";
  return `The storage server answered ${res.status}${code ? ` (${code})` : ""}.`;
};

/** Up to `limit` files under the connection's folder (PDF and Word by name), oldest key first. */
export async function listResumes(c: S3Config, opts: CallOpts & { limit?: number } = {}): Promise<S3Object[]> {
  const limit = opts.limit ?? 200;
  const found: S3Object[] = [];
  let token: string | null = null;
  for (let page = 0; page < 5 && found.length < limit; page++) {
    const q: Record<string, string> = { "list-type": "2", "max-keys": "500", ...(c.prefix ? { prefix: c.prefix } : {}), ...(token ? { "continuation-token": token } : {}) };
    const res = await call(c, objectUrl(c, undefined, q), opts);
    if (!res.ok) throw new Error(await explain(res));
    const { objects, next } = parseListXml(await res.text());
    found.push(...objects.filter((o) => /\.(pdf|docx)$/i.test(o.key)));
    if (!next) break;
    token = next;
  }
  return found.slice(0, limit);
}

/** The file's bytes, refusing anything over `maxBytes` before downloading it all. */
export async function getResume(c: S3Config, key: string, maxBytes: number, opts: CallOpts = {}): Promise<Buffer> {
  const res = await call(c, objectUrl(c, key), opts);
  if (!res.ok) throw new Error(await explain(res));
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > maxBytes) throw new Error(`${key} is over ${Math.round(maxBytes / 1048576)} MB.`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) throw new Error(`${key} is over ${Math.round(maxBytes / 1048576)} MB.`);
  return buf;
}
