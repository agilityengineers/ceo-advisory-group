import { NextResponse } from "next/server";
import { openAdvisorResource } from "@/features/advisors/store";
import { getSiteFeatures } from "@/server/features";
import { fileStore } from "@/server/services/storage";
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
  if (!site || !(await getSiteFeatures(site.id)).isOn("trusted_advisors")) return notFound();
  const key = new URL(request.url).searchParams.get("key");
  const found = await openAdvisorResource(site, decodeURIComponent(slug), id, key ? key.slice(0, 100) : null);
  if (!found) return notFound();
  if (found.kind === "link") {
    return NextResponse.redirect(found.url, { status: 302, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  }

  const { file } = found;
  if (file.sourceUrl) return NextResponse.redirect(file.sourceUrl, { status: 302, headers: { "Cache-Control": "no-store" } });
  if (!file.storageKey) return notFound();
  try {
    // A bucket hands out a link that works for one minute; local storage is streamed from here.
    const signed = await fileStore().signedUrl(file.storageKey, 60);
    if (signed) return NextResponse.redirect(signed, { status: 302, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
    const { stream, size } = await fileStore().read(file.storageKey);
    const headers = new Headers({
      "Content-Type": file.contentType,
      "Content-Disposition": `inline; filename="${file.filename.replace(/"/g, "")}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex",
    });
    if (size !== undefined) headers.set("Content-Length", String(size));
    return new NextResponse(stream, { headers });
  } catch {
    return notFound();
  }
}
