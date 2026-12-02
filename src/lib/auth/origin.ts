// Cross-site request forgery guard for route handlers. Server actions have their own built-in check; a route handler
// that changes something needs this one. A browser always sends Origin on a cross-site POST, so a missing or foreign
// Origin is refused. The page and the API must share a host (or match APP_URL).

export function sameOrigin(req: Request, appUrl: string | undefined = process.env.APP_URL): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    return false;
  }
  const allowed = new Set<string>();
  const own = req.headers.get("host");
  if (own) allowed.add(own);
  const forwarded = req.headers.get("x-forwarded-host");
  if (forwarded) allowed.add(forwarded.split(",")[0]!.trim());
  if (appUrl) {
    try {
      allowed.add(new URL(appUrl).host);
    } catch {
      /* a bad APP_URL does not widen what is allowed */
    }
  }
  return allowed.has(host);
}
