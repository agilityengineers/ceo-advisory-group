import { NextResponse } from "next/server";
import { siteOrigin } from "@/features/front-page/metadata";
import { sitemapEntries, sitemapXml } from "@/features/front-page/sitemap";
import { getSiteFeatures } from "@/server/features";
import { ownPageAt } from "@/server/tenancy/own-pages";
import { findSiteByHost } from "@/server/tenancy/sites";

/** Never tried while the app is built: the build may not read the database, which is brought up to date after it. */
export const dynamic = "force-dynamic";

/**
 * A site's sitemap, at /sitemap.xml on its own address: its front page,
 * its published landing pages and its meeting pages still to come. Worked
 * out as it is read, so a page published a minute ago is on it. A domain
 * that shows one chair's own page lists that page alone.
 */
export async function GET(_request: Request, context: { params: Promise<{ host: string }> }) {
  const { host } = await context.params;
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site) return new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
  const own = await ownPageAt(decodeURIComponent(host));
  const entries = own ? [{ url: `${siteOrigin(own.address)}/` }] : await sitemapEntries(site, await getSiteFeatures(site.id));
  return new NextResponse(sitemapXml(entries), { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=300" } });
}
