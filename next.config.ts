import type { NextConfig } from "next";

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
  const root = process.env.PLATFORM_ROOT_DOMAIN?.trim();
  return root ? [...hosts, root, `*.${root}`] : hosts;
}

const nextConfig: NextConfig = {
  // Pages here depend on who is signed in and which site's address was
  // used, so they are rendered per request. Cache Components (the
  // create-next-app default) is left off until public pages are tuned.
  poweredByHeader: false,
  // Lets the automated tests run their own copy beside a developer's.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  experimental: {
    serverActions: {
      allowedOrigins: allowedOrigins(),
      bodySizeLimit: "26mb",
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
        ],
      },
    ];
  },
};

export default nextConfig;
