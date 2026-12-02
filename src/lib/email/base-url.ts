import { baseUrl } from "@/lib/team/url";

/**
 * The address to put in emailed links. A link in an email must not be built from the request's Host header
 * (a forged header would point the link at someone else's site), so in production it comes only from APP_URL
 * (or Vercel's production address). In development the request address is fine. Null means "do not email a link".
 */
export async function emailBaseUrl(): Promise<string | null> {
  const configured = process.env.APP_URL?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercel) return `https://${vercel}`;
  if (process.env.NODE_ENV !== "production") return baseUrl();
  return null;
}
