import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse, type NextRequest } from "next/server";
import {
  classifyHost,
  EDGE_HOST_HEADER,
  EDGE_SECRET_HEADER,
  effectiveHost,
  hostingAddressSite,
  RESOLVED_HOST_HEADER,
} from "@/server/tenancy/host";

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
 */

function appHosts(): string[] {
  return (process.env.APP_HOSTS ?? "app.localhost:3000,localhost:3000")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

function route(request: NextRequest): NextResponse {
  const { host, viaEdge } = effectiveHost(request.headers, process.env.EDGE_SHARED_SECRET);
  const { pathname } = request.nextUrl;

  // /sites/... is an internal address. It is only ever reached by the
  // rewrite below, never typed by a visitor.
  if (pathname === "/sites" || pathname.startsWith("/sites/")) {
    return new NextResponse("Not found", { status: 404 });
  }

  // Before Cloudflare is set up: the hosting service's own address can show
  // one chosen site (see hostingAddressSite).
  const shownSite = viaEdge
    ? null
    : hostingAddressSite(host, pathname, process.env.HOSTING_ADDRESS_SITE, process.env.PLATFORM_ROOT_DOMAIN ?? "localhost");

  const headers = new Headers(request.headers);
  headers.set(RESOLVED_HOST_HEADER, shownSite ?? host);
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
  if (!shownSite && (shared || classifyHost(host, appHosts()) === "app")) {
    return NextResponse.next({ request: { headers } });
  }

  const url = request.nextUrl.clone();
  url.pathname = `/sites/${shownSite ?? host}${pathname === "/" ? "" : pathname}`;
  return NextResponse.rewrite(url, { request: { headers } });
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
