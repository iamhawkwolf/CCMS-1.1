import { headers } from "next/headers";

/** The site's public address: APP_URL if set, otherwise whatever the current request came in on. */
export async function baseUrl(): Promise<string> {
  const configured = process.env.APP_URL?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export const inviteLink = (base: string, token: string): string => `${base}/invite/${token}`;
