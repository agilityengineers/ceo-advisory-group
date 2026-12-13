import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse, type NextRequest } from "next/server";
import { clerkFrontendApi, contentSecurityPolicy, makeNonce } from "@/server/security-headers";
import {
  classifyHost,
  EDGE_HOST_HEADER,
  EDGE_SECRET_HEADER,
  effectiveHost,
  hostingAddressSite,
  redirectedStarterUrl,
  RESOLVED_HOST_HEADER,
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

function route(request: NextRequest): NextResponse {
  const { host, viaEdge } = effectiveHost(request.headers, process.env.EDGE_SHARED_SECRET);
  const { pathname, search } = request.nextUrl;
  const rootDomain = process.env.PLATFORM_ROOT_DOMAIN ?? "localhost";

  // Permanently redirect retired starter addresses (e.g. clarence.<root> -> clarence-williams.<root>).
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

  // /sites/... is an internal address. It is only ever reached by the
  // rewrite below, never typed by a visitor.
  if (pathname === "/sites" || pathname.startsWith("/sites/")) {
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
  if (!shownSite && (shared || appHost)) {
    response = NextResponse.next({ request: { headers } });
  } else {
    const url = request.nextUrl.clone();
    url.pathname = `/sites/${shownSite ?? host}${pathname === "/" ? "" : pathname}`;
    response = NextResponse.rewrite(url, { request: { headers } });
  }
  if (policy) response.headers.set("content-security-policy", policy);
  return response;
}

const withClerk = clerkMiddleware((_auth, request) => route(request));

export default process.env.AUTH_PROVIDER === "test" ? route : withClerk;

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
