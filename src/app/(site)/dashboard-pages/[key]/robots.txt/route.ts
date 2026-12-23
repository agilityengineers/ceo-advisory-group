import { NextResponse } from "next/server";
import { robotsText } from "@/features/front-page/sitemap";
import { dashboardListing } from "@/server/dashboard-landing";

/**
 * A dashboard's robots file, on its main address. While the page is not to
 * be listed it may still be read: a search engine that is kept from reading
 * it would never see the page asking not to be listed.
 */
export async function GET(_request: Request, context: { params: Promise<{ key: string }> }) {
  const listing = await dashboardListing((await context.params).key);
  if (!listing) return new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
  const text = listing.listed ? robotsText(listing.origin) : "User-agent: *\nAllow: /\n";
  return new NextResponse(text, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=300" } });
}
