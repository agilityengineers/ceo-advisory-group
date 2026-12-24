import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { loadPublicChairs } from "@/features/front-page/chairs";
import { platformDb, schema } from "@/server/db/client";
import { getFeaturesForSites } from "@/server/features";
import { logError } from "@/server/log";
import { ownPageOf } from "@/server/tenancy/own-pages";
import { primaryAddress } from "@/server/tenancy/sites";

/**
 * Area pages, as everything but the super admin's own screen reads them:
 * a published page with the chairs on it, and the list of published pages
 * for the platform's own page list and front page. The super admin's side
 * is src/features/admin/areas/.
 *
 * A chair is on an area page only because the super admin put them there.
 * They show only while they still have a page of their own to lead to.
 */

/** Where a chair's own page is, for the page that links to it to turn into an address. */
export type ChairPlace =
  /** A free account: a path on the platform's own site. */
  | { kind: "free"; path: string }
  /** An address the page has to itself. */
  | { kind: "own"; address: string }
  /** /chair/<name> on the chair's site. */
  | { kind: "site"; address: string; slug: string };

export type AreaChair = {
  memberId: string;
  siteId: string;
  siteName: string;
  name: string;
  title: string;
  /** "Alpharetta, GA", from the chair's profile. */
  city: string;
  bio: string;
  photoUrl: string | null;
  place: ChairPlace;
};

/**
 * Every chair who could be on an area page: a chair or co-chair of an
 * active chair site, with a page of their own that a visitor can open.
 * With `only`, just those members.
 */
export async function chairsWithPlaces(only?: readonly string[]): Promise<AreaChair[]> {
  if (only && only.length === 0) return [];
  const db = platformDb();
  const sites = await db.select().from(schema.sites).where(and(eq(schema.sites.kind, "chair"), eq(schema.sites.status, "active"))).orderBy(asc(schema.sites.name));
  if (sites.length === 0) return [];
  const [features, freePaths] = await Promise.all([
    getFeaturesForSites(sites.map((site) => site.id)),
    db.select({ siteId: schema.freePageAddresses.siteId, memberId: schema.freePageAddresses.memberId, path: schema.freePageAddresses.path }).from(schema.freePageAddresses).where(eq(schema.freePageAddresses.isCurrent, true)),
  ]);
  const found: AreaChair[] = [];
  for (const site of sites) {
    if (!features.get(site.id)?.isOn("chair_page")) continue;
    const chairs = (await loadPublicChairs(site.id)).filter((chair) => chair.memberId && chair.name && chair.page?.mode === "own" && (!only || only.includes(chair.memberId)));
    for (const chair of chairs) {
      let place: ChairPlace | null;
      if (site.accountLevel === "free") {
        const free = freePaths.find((row) => row.siteId === site.id && row.memberId === chair.memberId);
        place = free ? { kind: "free", path: free.path } : null;
      } else {
        const own = await ownPageOf(site.id, chair.memberId!);
        place = own ? { kind: "own", address: own.address } : { kind: "site", address: await primaryAddress(site), slug: chair.page!.slug };
      }
      // With nowhere to lead, a chair is not shown.
      if (!place) continue;
      found.push({ memberId: chair.memberId!, siteId: site.id, siteName: site.name, name: chair.name, title: chair.title, city: chair.city ?? "", bio: chair.bio, photoUrl: chair.photoUrl, place });
    }
  }
  // By name, for the super admin's list. A page keeps its own order.
  return found.sort((a, b) => a.name.localeCompare(b.name));
}

export type PublicAreaPage = { path: string; title: string; intro: string; chairs: AreaChair[]; updatedAt: Date };

/** The published area page at a path under "/of/", or null. */
export async function findAreaPage(path: string): Promise<PublicAreaPage | null> {
  const [page] = await platformDb().select().from(schema.areaPages).where(and(eq(schema.areaPages.path, path), eq(schema.areaPages.published, true))).limit(1);
  if (!page) return null;
  const chosen = await platformDb().select().from(schema.areaPageChairs).where(eq(schema.areaPageChairs.areaPageId, page.id)).orderBy(asc(schema.areaPageChairs.sort));
  const chairs = await chairsWithPlaces(chosen.map((row) => row.memberId));
  return {
    path: page.path,
    title: page.title,
    intro: page.intro,
    // In the super admin's order.
    chairs: chosen.flatMap((row) => chairs.filter((chair) => chair.memberId === row.memberId)),
    updatedAt: page.updatedAt,
  };
}

/** Every published area page, for the page list and for the links on the general site's front page. */
export async function listPublishedAreas(): Promise<{ path: string; title: string; updatedAt: Date }[]> {
  try {
    return await platformDb()
      .select({ path: schema.areaPages.path, title: schema.areaPages.title, updatedAt: schema.areaPages.updatedAt })
      .from(schema.areaPages)
      .where(eq(schema.areaPages.published, true))
      .orderBy(asc(schema.areaPages.title));
  } catch (error) {
    // The front page must not fail for want of its links.
    logError("Listing the area pages", error);
    return [];
  }
}

/** The members on each of these area pages, in order. */
export async function chosenChairs(pageIds: readonly string[]): Promise<Map<string, string[]>> {
  const chosen = new Map<string, string[]>();
  if (pageIds.length === 0) return chosen;
  const rows = await platformDb().select().from(schema.areaPageChairs).where(inArray(schema.areaPageChairs.areaPageId, [...pageIds])).orderBy(asc(schema.areaPageChairs.sort));
  for (const row of rows) chosen.set(row.areaPageId, [...(chosen.get(row.areaPageId) ?? []), row.memberId]);
  return chosen;
}
