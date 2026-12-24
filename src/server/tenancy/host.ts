/**
 * Working out which address a request was made to.
 *
 * Every chair domain reaches the one app through the Cloudflare Worker,
 * which passes the address the visitor typed in `x-site-host` together
 * with a shared secret. Without the right secret the header is ignored,
 * so nobody can reach the app directly and pretend to be another site.
 *
 * This file has no imports on purpose: the request proxy uses it too.
 */

export const EDGE_HOST_HEADER = "x-site-host";
export const EDGE_SECRET_HEADER = "x-edge-secret";
/** Set by the proxy for the rest of the app to read. */
export const RESOLVED_HOST_HEADER = "x-cag-host";
/** The visitor's own address, as the proxy worked it out. Set by the proxy only. */
export const VISITOR_HEADER = "x-cag-visitor";
/** The path and query the visitor asked for, before any rewrite. Set by the proxy only. */
export const PATH_HEADER = "x-cag-path";

/**
 * The name the Worker asks for a robots file under. The hosting service
 * answers /robots.txt itself on its own address, with a file that tells
 * every search engine to stay away, and the app never sees the request.
 * Every address that comes through the Worker reaches the app on that
 * address, so the Worker asks for this instead and the proxy reads it as
 * /robots.txt. Keep it the same as ROBOTS_ALIAS in worker/src/index.ts.
 */
export const ROBOTS_ALIAS = "/robots-file";

/**
 * Pages only a chair's site has. The platform's own site, on the main
 * domain, has none of them: the main domain used to show the first chair
 * site, so a link of this kind shared back then is sent on to that site.
 */
const CHAIR_SITE_PATHS = ["/chair", "/meetings", "/events", "/speakers", "/for", "/trusted-advisors"];

export function isChairSitePath(pathname: string): boolean {
  return CHAIR_SITE_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * Who sent a request, for the limits on public forms. Anyone can type an
 * X-Forwarded-For header, so its first entry is believed only when the
 * Worker sent the request: the Worker replaces the header with the address
 * Cloudflare saw. Otherwise the last entry is the one the hosting service's
 * own front door added, and the only one nobody else could write.
 */
export function visitorAddressFor(headers: { get(name: string): string | null }, viaEdge: boolean): string {
  const entries = (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  const address = viaEdge ? entries[0] : entries[entries.length - 1];
  return /^[0-9a-f.:]{2,45}$/i.test(address ?? "") ? address! : "unknown";
}

export function normalizeHost(raw: string | null | undefined): string {
  if (!raw) return "";
  let host = raw.trim().toLowerCase();
  // A list ("a, b") means the first hop.
  const comma = host.indexOf(",");
  if (comma >= 0) host = host.slice(0, comma).trim();
  if (host.endsWith(".")) host = host.slice(0, -1);
  // Default ports say nothing.
  host = host.replace(/:(80|443)$/, "");
  // Refuse anything that is not a plain host[:port].
  if (!/^[a-z0-9.-]+(:\d{1,5})?$/.test(host)) return "";
  return host;
}

export function stripPort(host: string): string {
  return host.replace(/:\d{1,5}$/, "");
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export type EffectiveHost = {
  /** The address the visitor used, lowercased. */
  host: string;
  /** True when it came from the Worker with the right secret. */
  viaEdge: boolean;
};

export function effectiveHost(
  headers: { get(name: string): string | null },
  edgeSecret: string | undefined,
): EffectiveHost {
  const direct = normalizeHost(headers.get("host"));
  const claimed = normalizeHost(headers.get(EDGE_HOST_HEADER));
  const presented = headers.get(EDGE_SECRET_HEADER) ?? "";
  if (edgeSecret && claimed && presented && constantTimeEqual(presented, edgeSecret)) {
    return { host: claimed, viaEdge: true };
  }
  return { host: direct, viaEdge: false };
}

export type HostKind = "app" | "site";

/**
 * The hosting service's own addresses for the app: Replit's preview and
 * published addresses, and Vercel's production, branch and per-deployment
 * addresses. They are never a chair's site, so they always count as the
 * app. This also keeps Replit's health check, which calls the published
 * address directly, on a page that answers.
 */
export function isHostingAddress(host: string): boolean {
  const bare = stripPort(host);
  return /\.(replit\.app|replit\.dev|repl\.co|vercel\.app)$/.test(bare);
}

/**
 * Paths that always belong to the app (sign-in, dashboards and the app's
 * own endpoints), whichever address they are opened on. No public site
 * page may start with one of these.
 */
const APP_PATHS = ["/sign-in", "/accept-invitation", "/dashboard", "/admin", "/preview", "/co-host", "/advisor", "/outreach", "/api", "/files", "/__clerk"];

export function isAppPath(pathname: string): boolean {
  return APP_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * Before Cloudflare is set up, a chair site has no address of its own that
 * reaches the app. With HOSTING_ADDRESS_SITE set to a site's slug, the
 * hosting service's own address (for example your-app.replit.app) shows
 * that site's public pages, as if the visitor had used its starter address,
 * while sign-in and the dashboards stay on their usual paths.
 *
 * Returns the starter address to show, or null to carry on as normal.
 */
export function hostingAddressSite(
  host: string,
  pathname: string,
  siteSlug: string | undefined,
  rootDomain: string,
): string | null {
  const slug = siteSlug?.trim().toLowerCase();
  if (!slug || !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(slug)) return null;
  if (!isHostingAddress(host) || isAppPath(pathname)) return null;
  return `${slug}.${stripPort(rootDomain.trim().toLowerCase())}`;
}

/** App hosts serve sign-in and dashboards. Every other host is a chair site. */
export function classifyHost(host: string, appHosts: readonly string[]): HostKind {
  return appHosts.includes(host) || isHostingAddress(host) ? "app" : "site";
}

/**
 * The starter address label for a host under the platform root, or null.
 * `jane.example.com` under `example.com` gives `jane`; deeper names and the
 * root itself give null.
 */
export function starterSlugFromHost(host: string, rootDomain: string): string | null {
  const bare = stripPort(host);
  const root = stripPort(rootDomain.toLowerCase());
  if (!bare.endsWith(`.${root}`)) return null;
  const label = bare.slice(0, -(root.length + 1));
  if (!label || label.includes(".")) return null;
  return label;
}

/**
 * When a request arrives on a retired starter address (such as
 * `clarence.ceo-advisory-group.com`), returns the 301 destination URL on the
 * replacement starter address with the exact same path and query string.
 */
export function redirectedStarterUrl(
  host: string,
  pathname: string,
  search: string,
  rootDomain: string,
  protocol: string,
  redirects: Readonly<Record<string, string>>,
): string | null {
  const slug = starterSlugFromHost(host, rootDomain);
  if (!slug) return null;
  const targetSlug = redirects[slug];
  if (!targetSlug) return null;
  const portMatch = host.match(/:(\d{1,5})$/);
  const port = portMatch ? `:${portMatch[1]}` : "";
  const root = stripPort(rootDomain.trim().toLowerCase());
  const scheme = protocol.endsWith(":") ? protocol : `${protocol}:`;
  return `${scheme}//${targetSlug}.${root}${port}${pathname}${search}`;
}

/**
 * In production, requests arriving directly on `*.replit.app` (not through the
 * Cloudflare Worker) are redirected to the canonical app host so nobody signs
 * in on the `.replit.app` address. `/api/health` stays local for Replit probes.
 */
export function directReplitAppRedirectUrl(
  host: string,
  pathname: string,
  search: string,
  viaEdge: boolean,
  configuredAppHosts: readonly string[],
  nodeEnv: string | undefined,
): string | null {
  if (nodeEnv !== "production" || viaEdge) return null;
  if (pathname === "/api/health") return null;
  if (!stripPort(host).endsWith(".replit.app")) return null;
  const canonical = configuredAppHosts[0]?.trim().toLowerCase();
  if (!canonical) return null;
  const bareCanonical = stripPort(canonical);
  if (
    bareCanonical === "localhost" ||
    bareCanonical.endsWith(".localhost") ||
    bareCanonical === "127.0.0.1" ||
    bareCanonical.endsWith(".replit.app")
  ) {
    return null;
  }
  return `https://${canonical}${pathname}${search}`;
}

/**
 * Computes the trusted public URL for a request that arrived through the
 * Cloudflare Worker with a valid `x-edge-secret`. When `viaEdge` is false,
 * returns null so untrusted headers are never used to rewrite Clerk's URL.
 */
export function trustedEdgePublicUrl(
  pathname: string,
  search: string,
  headers: { get(name: string): string | null },
  edgeSecret: string | undefined,
): { url: string; host: string } | null {
  const { host, viaEdge } = effectiveHost(headers, edgeSecret);
  if (!viaEdge || !host) return null;
  return { url: `https://${host}${pathname}${search}`, host };
}

/**
 * The app has one address it lives at: the first of APP_HOSTS. Any other
 * in that list is one it used to live at, kept so links in emails already
 * sent, bookmarks and the sign-in page people remember still arrive. A
 * page asked for there is the same page at the first address, for good.
 *
 * The app's own endpoints stay where they are: another service may still
 * be calling one at the old address (a payment or Slack message cannot
 * follow a redirect), and /api/edge-check says what an address reaches.
 * In production only: on a developer's machine every listed address works.
 */
export function earlierAppHostUrl(host: string, pathname: string, search: string, configuredAppHosts: readonly string[], nodeEnv: string | undefined): string | null {
  if (nodeEnv !== "production") return null;
  const hosts = configuredAppHosts.map((one) => one.trim().toLowerCase()).filter(Boolean);
  const [first, ...earlier] = hosts;
  if (!first || !earlier.includes(host) || host === first) return null;
  if (/^\/(?:api|files|__clerk)(?:\/|$)/.test(pathname)) return null;
  return `https://${first}${pathname}${search}`;
}
