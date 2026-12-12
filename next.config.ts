import type { NextConfig } from "next";
import { staticSecurityHeaders } from "./src/server/security-headers";

/**
 * Hosts allowed to post forms to the app. Requests reach the app through
 * the Cloudflare Worker, so the address in the browser differs from the
 * address the app itself listens on.
 */
function allowedOrigins(): string[] {
  const hosts = (process.env.APP_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean);
  const replitDev = process.env.REPLIT_DEV_DOMAIN?.trim();
  if (replitDev) hosts.push(replitDev);
  const root = process.env.PLATFORM_ROOT_DOMAIN?.trim();
  return root ? [...hosts, root, `*.${root}`] : hosts;
}

function devOrigins(): string[] {
  const origins = ["localhost", "127.0.0.1", "*.replit.dev", "*.repl.co"];
  const replitDev = process.env.REPLIT_DEV_DOMAIN?.trim();
  if (replitDev) origins.push(replitDev);
  return origins;
}

const nextConfig: NextConfig = {
  // Pages here depend on who is signed in and which site's address was
  // used, so they are rendered per request. Cache Components (the
  // create-next-app default) is left off until public pages are tuned.
  poweredByHeader: false,
  allowedDevOrigins: devOrigins(),
  // Lets the automated tests run their own copy beside a developer's.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  experimental: {
    serverActions: {
      allowedOrigins: allowedOrigins(),
      bodySizeLimit: "26mb",
    },
    // The proxy reads every request first and would otherwise keep only
    // the first 10 MB of an upload, cutting off a 25 MB resource.
    proxyClientMaxBodySize: "26mb",
  },
  async headers() {
    return [
      {
        source: "/:path*",
        // The Content-Security-Policy is set per request by the proxy (src/proxy.ts).
        headers: staticSecurityHeaders(process.env.NODE_ENV === "production"),
      },
    ];
  },
};

export default nextConfig;
