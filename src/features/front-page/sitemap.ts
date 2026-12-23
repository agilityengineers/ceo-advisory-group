import "server-only";
import { landingPath } from "@/features/landing-pages/rules";
import { publishedLandingPages } from "@/features/landing-pages/store";
import { meetingPath } from "@/features/meetings/rules";
import { upcomingMeetings } from "@/features/meetings/store";
import type { SiteFeatures } from "@/server/features";
import { isMainSite, primaryAddress, type SiteRecord } from "@/server/tenancy/sites";
import { siteOrigin } from "./metadata";
import { freePagePath } from "@/features/free-pages/rules";
import { listPublishedAreas } from "@/server/area-pages";
import { listFreePages } from "@/server/free-pages";

/**
 * What a site tells search engines to read: its front page, its published
 * landing pages and its published meeting pages still to come. Only pages
 * a visitor can open, each on the site's own address, and nothing of any
 * other site.
 *
 * A landing page is linked from nowhere on the site (a chair sends it to
 * people), so this list is how a search engine finds one.
 */

export type SitemapEntry = { url: string; lastModified?: Date };

/** The site's address with its scheme: where its pages, its sitemap and its canonical links all point. */
export async function sitemapOrigin(site: Pick<SiteRecord, "id" | "slug">): Promise<string> {
  return siteOrigin(await primaryAddress(site));
}

export async function sitemapEntries(site: SiteRecord, features: Pick<SiteFeatures, "isOn">): Promise<SitemapEntry[]> {
  const origin = await sitemapOrigin(site);
  const [landing, meetings] = await Promise.all([
    features.isOn("ai_landing_pages") ? publishedLandingPages(site.id) : [],
    features.isOn("meetings") ? upcomingMeetings(site) : [],
  ]);
  // Free chairs' pages live on the platform's own site, so its list is where a search engine finds them.
  const free = isMainSite(site) ? await listFreePages() : [];
  // And the area pages the super admin has published.
  const areas = isMainSite(site) ? await listPublishedAreas() : [];
  return [
    { url: `${origin}/` },
    ...areas.map((page) => ({ url: `${origin}${freePagePath(page.path)}`, lastModified: page.updatedAt })),
    ...free.map((page) => ({ url: `${origin}${freePagePath(page.path)}` })),
    ...landing.map((page) => ({ url: `${origin}${landingPath(page.slug)}`, lastModified: page.publishedAt ?? undefined })),
    ...meetings.map((meeting) => ({ url: `${origin}${meetingPath(meeting.slug)}` })),
  ];
}

const escapeXml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/** The list in the sitemap format (sitemaps.org). */
export function sitemapXml(entries: SitemapEntry[]): string {
  const urls = entries
    .map((entry) => `  <url>\n    <loc>${escapeXml(entry.url)}</loc>${entry.lastModified ? `\n    <lastmod>${entry.lastModified.toISOString()}</lastmod>` : ""}\n  </url>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

/** What a site's robots file says: every page may be read, and where the sitemap is. */
export function robotsText(origin: string): string {
  return `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n`;
}
