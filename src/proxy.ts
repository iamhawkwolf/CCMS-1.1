// Runs before every page. Its one job: a banner message ("?error=" or "?notice=") is shown only when the app itself wrote it
// a moment ago (see src/lib/flash.ts). Anything else is removed from the address before the page sees it.
import { NextResponse, type NextRequest } from "next/server";
import { FLASH_KEYS, flashIsValid } from "@/lib/flash";

export function proxy(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  if (!FLASH_KEYS.some((k) => p.has(k)) && !p.has("fsig")) return NextResponse.next();
  if (flashIsValid(p)) return NextResponse.next();
  const url = req.nextUrl.clone();
  for (const k of [...FLASH_KEYS, "fts", "fsig"]) url.searchParams.delete(k);
  // Only a plain page visit is sent to the clean address; a form post keeps going and its message is simply not trusted.
  if (req.method !== "GET" && req.method !== "HEAD") return NextResponse.next();
  return NextResponse.redirect(url, 307);
}

export const config = { matcher: ["/((?!_next/|api/|favicon|.*\\.(?:png|jpg|jpeg|svg|ico|webp|css|js|map|txt|woff2?)$).*)"] };
