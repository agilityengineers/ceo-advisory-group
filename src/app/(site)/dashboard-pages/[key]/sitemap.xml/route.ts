import { NextResponse } from "next/server";
import { sitemapXml } from "@/features/front-page/sitemap";
import { dashboardListing } from "@/server/dashboard-landing";
import { PLATFORM_DASHBOARD } from "@/server/platform-pages";

/** Never tried while the app is built: the build may not read the database, which is brought up to date after it. */
export const dynamic = "force-dynamic";

/** A dashboard's page list, on its main address: its landing page and, for the dashboard chairs sign in to, the platform's Terms and Privacy. Only while search engines may list it. */
export async function GET(_request: Request, context: { params: Promise<{ key: string }> }) {
  const { key } = await context.params;
  const listing = await dashboardListing(key);
  if (!listing?.listed) return new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
  const entries: { url: string; lastModified?: Date }[] = [{ url: `${listing.origin}/`, lastModified: listing.publishedAt ?? undefined }];
  if (key === PLATFORM_DASHBOARD) entries.push({ url: `${listing.origin}/terms` }, { url: `${listing.origin}/privacy` });
  return new NextResponse(sitemapXml(entries), { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=300" } });
}
