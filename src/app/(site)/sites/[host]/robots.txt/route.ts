import { NextResponse } from "next/server";
import { robotsText, sitemapOrigin } from "@/features/front-page/sitemap";
import { findSiteByHost } from "@/server/tenancy/sites";

/** Never tried while the app is built: the build may not read the database, which is brought up to date after it. */
export const dynamic = "force-dynamic";

/** A site's robots file, at /robots.txt on its own address: every page may be read, and where its sitemap is. */
export async function GET(_request: Request, context: { params: Promise<{ host: string }> }) {
  const { host } = await context.params;
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site) return new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
  return new NextResponse(robotsText(await sitemapOrigin(site)), { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=300" } });
}
