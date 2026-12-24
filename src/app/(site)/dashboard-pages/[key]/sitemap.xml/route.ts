import { NextResponse } from "next/server";
import { sitemapXml } from "@/features/front-page/sitemap";
import { dashboardListing } from "@/server/dashboard-landing";

/** Never tried while the app is built: the build may not read the database, which is brought up to date after it. */
export const dynamic = "force-dynamic";

/** A dashboard's page list, on its main address: its landing page, and only while search engines may list it. */
export async function GET(_request: Request, context: { params: Promise<{ key: string }> }) {
  const listing = await dashboardListing((await context.params).key);
  if (!listing?.listed) return new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
  const entries = [{ url: `${listing.origin}/`, lastModified: listing.publishedAt ?? undefined }];
  return new NextResponse(sitemapXml(entries), { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=300" } });
}
