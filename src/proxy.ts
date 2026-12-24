import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextRequest, NextResponse, type NextFetchEvent } from "next/server";
import { pageAddressAsked } from "@/features/addresses/rules";
import { movedPagePath } from "@/features/addresses/moved";
import { dashboardPageAt, spareAddressTarget } from "@/server/dashboards";
import { logError } from "@/server/log";
import { freeTargetFor } from "@/server/free-pages";
import { siteAddressFor } from "@/server/tenancy/own-pages";
import { clerkFrontendApi, contentSecurityPolicy, makeNonce } from "@/server/security-headers";
import {
  classifyHost,
  directReplitAppRedirectUrl,
  earlierAppHostUrl,
  EDGE_HOST_HEADER,
  EDGE_SECRET_HEADER,
  effectiveHost,
  hostingAddressSite,
  PATH_HEADER,
  redirectedStarterUrl,
  RESOLVED_HOST_HEADER,
  ROBOTS_ALIAS,
  stripPort,
  trustedEdgePublicUrl,
  VISITOR_HEADER,
  visitorAddressFor,
} from "@/server/tenancy/host";
import { SLUG_REDIRECTS } from "@/server/tenancy/slugs";

/**
 * Runs before every page. It answers one question: which address did the
 * visitor use?
 *
 *   An app host (sign-in and dashboards)  ->  carry on as normal.
 *   Any other host (a chair's site)       ->  show that site's pages, which
 *                                             live under /sites/<host>/...
 *   A dashboard's main address            ->  show its landing page, which
 *                                             lives under /dashboard-pages/<key>
 *   A dashboard's spare address           ->  go to its main address, for good.
 *   A chair's domain that shows only      ->  show that page, and send every
 *   their own page                            other page to the site's main address.
 *
 *   A free account's own address          ->  go to its one page, on the main domain.
 *
 * A dashboard that is switched off answers on none of its addresses: no
 * site holds them, so they are "not found" like any address the platform
 * does not know.
 *
 * It decides nothing about who may see what. Every page and action checks
 * that for itself on the server.
 *
 * It also gives each page its Content-Security-Policy, with a nonce made
 * for this one request: Next.js reads the nonce from the request's copy of
 * the header and puts it on every script it writes.
 */

function appHosts(): string[] {
  return (process.env.APP_HOSTS ?? "app.localhost:3000,localhost:3000")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Rebuilds a NextRequest with the verified forwarded headers from the
 * Cloudflare Worker while preserving `request.url` on Next.js's own origin.
 *
 * Keeping `request.url` unchanged is critical: Clerk's `decorateRequest` sets
 * `x-middleware-rewrite` from `request.url`, and if `request.url` has a
 * different origin from the incoming server request, Next.js treats the
 * rewrite as an external HTTP proxy back out to Cloudflare (causing a loop).
 * Meanwhile, `ClerkRequest.deriveUrlFromHeaders` derives `clerkUrl` (and its
 * handshake `redirect_url`) from `x-forwarded-host` and `x-forwarded-proto`.
 */
export function rebuildRequestForEdgeHost(request: NextRequest, edgeSecret: string | undefined): NextRequest {
  const trusted = trustedEdgePublicUrl(request.nextUrl.pathname, request.nextUrl.search, request.headers, edgeSecret);
  if (!trusted) return request;

  const headers = new Headers(request.headers);
  headers.set("host", trusted.host);
  headers.set("x-forwarded-host", trusted.host);
  headers.set("x-forwarded-proto", "https");
  headers.set("x-forwarded-port", "443");

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const init: RequestInit & { duplex?: "half" } = {
    method: request.method,
    headers,
    ...(hasBody ? { body: request.body, duplex: "half" } : {}),
  };
  return new NextRequest(request.url, init as ConstructorParameters<typeof NextRequest>[1]);
}

async function route(request: NextRequest): Promise<NextResponse> {
  const { host, viaEdge } = effectiveHost(request.headers, process.env.EDGE_SHARED_SECRET);
  const { pathname } = request.nextUrl;
  const rootDomain = process.env.PLATFORM_ROOT_DOMAIN ?? "localhost";

  // /sites/... and /dashboard-pages/... are internal addresses. They are only
  // ever reached by the rewrite below, never typed by a visitor.
  if (/^\/(?:sites|dashboard-pages)(?:\/|$)/.test(pathname)) {
    return new NextResponse("Not found", { status: 404 });
  }

  // Before Cloudflare is set up: the hosting service's own address can show
  // one chosen site (see hostingAddressSite).
  const shownSite = viaEdge
    ? null
    : hostingAddressSite(host, pathname, process.env.HOSTING_ADDRESS_SITE, rootDomain);

  const headers = new Headers(request.headers);
  headers.set(RESOLVED_HOST_HEADER, shownSite ?? host);
  // Worked out here, where it is known whether the Worker sent the request.
  headers.set(VISITOR_HEADER, visitorAddressFor(request.headers, viaEdge));
  // What was asked for, before the rewrite below changes the path.
  headers.set(PATH_HEADER, `${pathname}${request.nextUrl.search}`);
  // The secret has done its job; do not pass it further.
  headers.delete(EDGE_SECRET_HEADER);
  headers.delete(EDGE_HOST_HEADER);
  if (viaEdge) {
    // Sign-in and form posts compare the browser's address with these.
    headers.set("x-forwarded-host", host);
    headers.set("x-forwarded-proto", "https");
  }

  // Shared routes answer on every host: the app's own endpoints and files.
  const shared = pathname.startsWith("/api/") || pathname.startsWith("/files/") || pathname.startsWith("/__clerk/");
  const appHost = !shownSite && classifyHost(host, appHosts()) === "app";

  const policy = shared
    ? null
    : contentSecurityPolicy({
        nonce: makeNonce(),
        appHost,
        clerkFrontendApi: process.env.AUTH_PROVIDER === "test" ? null : clerkFrontendApi(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY),
        development: process.env.NODE_ENV === "development",
      });
  if (policy) headers.set("content-security-policy", policy);

  let response: NextResponse;
  if (!shownSite && appHost && pathname === "/robots.txt") {
    // Said outright, because the Worker asked for it under another name (ROBOTS_ALIAS).
    response = NextResponse.rewrite(request.nextUrl.clone(), { request: { headers } });
  } else if (!shownSite && (shared || appHost)) {
    response = NextResponse.next({ request: { headers } });
  } else {
    const url = request.nextUrl.clone();
    const dashboard = shownSite ? null : await dashboardPageAt(host);
    const pages = dashboard ? `/dashboard-pages/${dashboard}` : `/sites/${shownSite ?? host}`;
    url.pathname = `${pages}${pathname === "/" ? "" : pathname}`;
    response = NextResponse.rewrite(url, { request: { headers } });
  }
  if (policy) response.headers.set("content-security-policy", policy);
  return response;
}

const withClerk = clerkMiddleware((_auth, request) => route(request));

/**
 * An old address of a meeting page, event or landing page on a chair's
 * site: a permanent (301) redirect to the page's address today, keeping
 * the query string. Null for anything else, and whenever the lookup
 * fails: the request then carries on as it would have.
 */
async function movedPage(request: NextRequest, host: string, viaEdge: boolean): Promise<NextResponse | null> {
  const { pathname, search } = request.nextUrl;
  if ((request.method !== "GET" && request.method !== "HEAD") || !pageAddressAsked(pathname)) return null;
  const rootDomain = process.env.PLATFORM_ROOT_DOMAIN ?? "localhost";
  const shownSite = viaEdge ? null : hostingAddressSite(host, pathname, process.env.HOSTING_ADDRESS_SITE, rootDomain);
  if (!shownSite && classifyHost(host, appHosts()) === "app") return null;
  try {
    const to = await movedPagePath(shownSite ?? host, pathname);
    if (!to) return null;
    // On the address the visitor used: Next.js wants it whole.
    const scheme = viaEdge ? "https:" : request.nextUrl.protocol;
    return NextResponse.redirect(`${scheme}//${host}${to}${search}`, 301);
  } catch (error) {
    logError("Looking up a moved page address", error);
    return null;
  }
}

/**
 * A dashboard's spare address: a permanent (301) redirect to the same path
 * on its main address. The app's own endpoints stay, so /api/edge-check
 * can say what a spare address reaches. Null for every other address.
 */
async function spareAddress(request: NextRequest, host: string, viaEdge: boolean): Promise<NextResponse | null> {
  const { pathname, search } = request.nextUrl;
  if (pathname.startsWith("/api/") || classifyHost(host, appHosts()) === "app") return null;
  const target = await spareAddressTarget(host);
  if (!target) return null;
  const response = NextResponse.redirect(`${viaEdge ? "https:" : request.nextUrl.protocol}//${target}${pathname}${search}`, 301);
  // Search engines read 301 as "for good". Browsers would keep it for good too: told to ask
  // each time, an old one cannot send them in a circle after the main address changes.
  response.headers.set("cache-control", "no-cache");
  return response;
}

/**
 * A page of the whole site, asked for on a domain that shows one chair's
 * own page: a redirect to it on the site's main address. Not for good: the
 * chair may let the domain show the whole site again. Null for any other
 * request, and whenever the lookup fails.
 */
async function wholeSitePage(request: NextRequest, host: string, viaEdge: boolean): Promise<NextResponse | null> {
  const { pathname, search } = request.nextUrl;
  if ((request.method !== "GET" && request.method !== "HEAD") || /^\/(?:api|files|__clerk)\//.test(pathname) || classifyHost(host, appHosts()) === "app") return null;
  try {
    const target = await siteAddressFor(host, pathname);
    return target ? NextResponse.redirect(`${viaEdge ? "https:" : request.nextUrl.protocol}//${target}${pathname}${search}`, 307) : null;
  } catch (error) {
    logError("Looking up a page on a domain with its own page", error);
    return null;
  }
}

/**
 * A free account has one page, on the main domain. A request to the name
 * held for it, or to a domain it connected while it was a full account,
 * goes there: to the page, or to its form. Not for good: the chair may
 * move up, and the address is then their own again. Null for any other
 * request, and whenever the lookup fails.
 */
async function freeAccountPage(request: NextRequest, host: string, viaEdge: boolean): Promise<NextResponse | null> {
  const { pathname } = request.nextUrl;
  if ((request.method !== "GET" && request.method !== "HEAD") || /^\/(?:api|files|__clerk)\//.test(pathname) || classifyHost(host, appHosts()) === "app") return null;
  try {
    const target = await freeTargetFor(host);
    if (!target) return null;
    // On a developer machine the sites answer on the port the page was asked on.
    const port = /:/.test(target.host) ? "" : host.slice(stripPort(host).length);
    const form = pathname === "/interview" ? "/interview" : "";
    return NextResponse.redirect(`${viaEdge ? "https:" : request.nextUrl.protocol}//${target.host}${port}${target.path}${form}`, 307);
  } catch (error) {
    logError("Looking up a free account's page", error);
    return null;
  }
}

/**
 * A robots file the Worker asked for under its other name: the same
 * request, for /robots.txt. Everything after this sees only that.
 */
function robotsAsked(request: NextRequest): NextRequest {
  if (request.nextUrl.pathname !== ROBOTS_ALIAS || (request.method !== "GET" && request.method !== "HEAD")) return request;
  const url = request.nextUrl.clone();
  url.pathname = "/robots.txt";
  return new NextRequest(url, { method: request.method, headers: request.headers });
}

export default async function proxy(incoming: NextRequest, event: NextFetchEvent) {
  const request = robotsAsked(incoming);
  const edgeSecret = process.env.EDGE_SHARED_SECRET;
  const { host, viaEdge } = effectiveHost(request.headers, edgeSecret);
  const { pathname, search } = request.nextUrl;

  // 1. Verify x-edge-secret FIRST. Only requests that did NOT arrive through
  //    the Cloudflare Worker with a valid secret are redirected off *.replit.app.
  //    /api/health stays local for Replit health probes.
  if (!viaEdge) {
    const canonicalRedirect = directReplitAppRedirectUrl(
      host,
      pathname,
      search,
      false,
      appHosts(),
      process.env.NODE_ENV,
    );
    if (canonicalRedirect) {
      return NextResponse.redirect(canonicalRedirect, 307);
    }
  }

  // 1b. An address the app used to live at leads to the one it lives at now.
  if (request.method === "GET" || request.method === "HEAD") {
    const now = earlierAppHostUrl(host, pathname, search, appHosts(), process.env.NODE_ENV);
    if (now) {
      const response = NextResponse.redirect(now, 301);
      // For good as far as a search engine is concerned. A browser asks each time, so a later change cannot trap it.
      response.headers.set("cache-control", "no-cache");
      return response;
    }
  }

  // 2. Permanently redirect retired starter addresses (e.g. clarence.<root> -> clarence-williams.<root>).
  const rootDomain = process.env.PLATFORM_ROOT_DOMAIN ?? "localhost";
  const movedTo = redirectedStarterUrl(
    host,
    pathname,
    search,
    rootDomain,
    viaEdge ? "https:" : request.nextUrl.protocol,
    SLUG_REDIRECTS,
  );
  if (movedTo) {
    return NextResponse.redirect(movedTo, 301);
  }

  // 3. A dashboard's spare address leads to its main one.
  const spare = await spareAddress(request, host, viaEdge);
  if (spare) return spare;

  // 4. A domain that shows one chair's own page has no other page of the site.
  const elsewhere = await wholeSitePage(request, host, viaEdge);
  if (elsewhere) return elsewhere;

  // 5. A free account's own addresses lead to its one page, on the main domain.
  const free = await freeAccountPage(request, host, viaEdge);
  if (free) return free;

  // 6. An old address of a page that was published under a new one leads to it.
  const moved = await movedPage(request, host, viaEdge);
  if (moved) return moved;

  // 7. When the request came through the Cloudflare Worker with a valid secret,
  //    restore the verified forwarded headers BEFORE Clerk runs (keeping
  //    request.url on Next.js's own origin so rewrites stay internal).
  const effectiveRequest = viaEdge ? rebuildRequestForEdgeHost(request, edgeSecret) : request;
  return process.env.AUTH_PROVIDER === "test" ? route(effectiveRequest) : withClerk(effectiveRequest, event);
}

export const config = {
  matcher: [
    // Skip Next.js internals and static files, unless found in search params
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // Always run for API routes
    "/(api|trpc)(.*)",
    // Always run for Clerk-specific frontend API routes
    "/__clerk/(.*)",
  ],
};
