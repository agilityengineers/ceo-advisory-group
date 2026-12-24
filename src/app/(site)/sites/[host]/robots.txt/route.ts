import { NextResponse } from "next/server";
import { siteOrigin } from "@/features/front-page/metadata";
import { robotsText, sitemapOrigin } from "@/features/front-page/sitemap";
import { ownPageAt } from "@/server/tenancy/own-pages";
import { findSiteByHost } from "@/server/tenancy/sites";

/** Never tried while the app is built: the build may not read the database, which is brought up to date after it. */
export const dynamic = "force-dynamic";

/** A site's robots file, at /robots.txt on its own address: every page may be read, and where its sitemap is. */
export async function GET(_request: Request, context: { params: Promise<{ host: string }> }) {
  const { host } = await context.params;
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site) return new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
  const own = await ownPageAt(decodeURIComponent(host));
  return new NextResponse(robotsText(own ? siteOrigin(own.address) : await sitemapOrigin(site)), { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=300" } });
}
