import { NextResponse } from "next/server";
import { openAdvisorResource } from "@/features/advisors/store";
import { getSiteFeatures } from "@/server/features";
import { fileResponse } from "@/server/files";
import { movedChairSiteLink } from "@/server/tenancy/moved-links";
import { findSiteByHost } from "@/server/tenancy/sites";

const notFound = () => new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });

/**
 * One article or resource from an advisor's profile. Every resource, file
 * or link, is only ever reached here, and the rules are checked each time:
 * the page must be on and published, and a members-only page or advisor
 * needs the private link's key. A stored file is private, so its plain
 * file address finds nothing.
 */
export async function GET(request: Request, context: { params: Promise<{ host: string; slug: string; id: string }> }) {
  const { host, slug, id } = await context.params;
  if (!/^[a-z0-9]{6,32}$/.test(id)) return notFound();
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site) return notFound();
  // A link shared when the main domain showed the first chair site: sent on to that site, key and all, where the rules are checked.
  const moved = await movedChairSiteLink(site);
  if (moved) return NextResponse.redirect(moved, { status: 307, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  if (!(await getSiteFeatures(site.id)).isOn("trusted_advisors")) return notFound();
  const key = new URL(request.url).searchParams.get("key");
  const found = await openAdvisorResource(site, decodeURIComponent(slug), id, key ? key.slice(0, 100) : null);
  if (!found) return notFound();
  if (found.kind === "link") {
    return NextResponse.redirect(found.url, { status: 302, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  }

  const { file } = found;
  if (file.sourceUrl) return NextResponse.redirect(file.sourceUrl, { status: 302, headers: { "Cache-Control": "no-store" } });
  try {
    return (await fileResponse(file, "private")) ?? notFound();
  } catch {
    return notFound();
  }
}
