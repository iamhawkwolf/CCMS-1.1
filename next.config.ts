import type { NextConfig } from "next";

// Headers that every page gets. The app never needs to be shown inside another site's frame, never needs the camera or microphone,
// and should tell the browser to keep to https once it has seen it.
const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Forms that send a file (up to 4 MB) go through server actions, whose default body limit is 1 MB.
  experimental: { serverActions: { bodySizeLimit: "5mb" } },
  // The PDF code reads the bundled fonts from disk at run time; make sure a serverless build ships them.
  outputFileTracingIncludes: { "/**": ["./assets/fonts/**"] },
  // Safe-by-default response headers for every page and download.
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
};

export default nextConfig;
