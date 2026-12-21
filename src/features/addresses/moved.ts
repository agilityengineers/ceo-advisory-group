import "server-only";
import { and, eq, ne, sql } from "drizzle-orm";
import { schema, siteDb, type SiteTx } from "@/server/db/client";
import { getSiteFeatures } from "@/server/features";
import { findSiteByHost } from "@/server/tenancy/sites";
import { pageAddressAsked, type PageFolder } from "./rules";

/**
 * Old page addresses. A meeting page, event or landing page that was
 * published under a new address keeps the old ones (`previous_slugs`),
 * and this works out where an old one leads, so that the request proxy
 * can answer it with a permanent (301) redirect. Next.js's own
 * `permanentRedirect` answers 308, which is why this is done before the
 * page is reached.
 *
 * An address leads to a page only while the page is published, its
 * feature is on, and no page of its kind answers at that address itself.
 */

const FEATURE: Record<PageFolder, string> = { meetings: "meetings", events: "events", for: "ai_landing_pages" };

/** Where an old address of a kind of page now leads: the published page that used to answer there, by its address today. */
async function movedTo(tx: SiteTx, folder: PageFolder, slug: string): Promise<string | null> {
  const table = folder === "meetings" ? schema.meetingPages : folder === "events" ? schema.events : schema.landingPages;
  const moved = await tx
    .select({ slug: table.slug })
    .from(table)
    .where(and(eq(table.status, "published"), ne(table.slug, slug), sql`${slug} = any(${table.previousSlugs})`))
    .limit(1);
  if (moved.length === 0) return null;
  // A page that answers at the address itself wins: it is what the visitor asked for.
  const live = await tx
    .select({ id: table.id })
    .from(table)
    .where(and(eq(table.slug, slug), eq(table.status, "published")))
    .limit(1);
  return live.length > 0 ? null : moved[0].slug;
}

/**
 * Where an old address on a site's host now leads: "/meetings/ceo-peer-group-january-2027",
 * or null when the path is not an old page address there.
 */
export async function movedPagePath(host: string, pathname: string): Promise<string | null> {
  const asked = pageAddressAsked(pathname);
  if (!asked) return null;
  const site = await findSiteByHost(host);
  if (!site) return null;
  const now = await siteDb(site.id, (tx) => movedTo(tx, asked.folder, asked.slug));
  if (!now) return null;
  // A switched-off feature has no working address, old or new.
  if (!(await getSiteFeatures(site.id)).isOn(FEATURE[asked.folder])) return null;
  return `/${asked.folder}/${now}`;
}
