import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { chairLink, webLink, type ChairLink } from "@/features/chair-page/links";
import { platformDb, schema } from "@/server/db/client";
import { getFeaturesForSites } from "@/server/features";
import { publicFilePath } from "@/server/files";
import { starterAddress } from "@/server/tenancy/sites";

/**
 * The narrow door from the platform's own site to the chair sites.
 *
 * The main site names no chair on its front page. A visitor who wants one
 * goes a step further, to "Meet the chairs", which lists the chairs of the
 * chair sites. Feature code may not read across sites itself, so this
 * answers exactly what that page prints: what each chair already shows on
 * their own public site, and where that site is. Nothing private leaves
 * here: no sign-in address, and no site that is suspended, switched off
 * the list, or still waiting for its chair to sign in.
 */

export type ListedChair = {
  name: string;
  title: string;
  /** "Alpharetta, GA", when the chair gave one. */
  city: string;
  photoUrl: string | null;
  /** Where the chair's name leads: their chair page, their Vistage page, or nowhere. */
  about: ChairLink | null;
};

export type ListedSite = {
  siteId: string;
  siteName: string;
  /** The site's own address with its scheme, for "Visit the site". */
  origin: string;
  /** One chair, or the two a site shows together. */
  chairs: ListedChair[];
};

const DEFAULT_TITLE = "Vistage Chair";
const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/**
 * The chairs to list on the main site, by name. `originFor` turns a
 * site's address into a link (the caller knows the scheme and, on a
 * developer machine, the port).
 */
export async function loadChairDirectory(originFor: (address: string) => string): Promise<ListedSite[]> {
  const db = platformDb();
  const sites = await db
    .select()
    .from(schema.sites)
    .where(and(eq(schema.sites.kind, "chair"), eq(schema.sites.status, "active")))
    .orderBy(asc(schema.sites.createdAt));
  if (sites.length === 0) return [];
  const ids = sites.map((site) => site.id);

  const [features, domains, members] = await Promise.all([
    getFeaturesForSites(ids),
    db
      .select({ siteId: schema.siteDomains.siteId, hostname: schema.siteDomains.hostname })
      .from(schema.siteDomains)
      .where(and(inArray(schema.siteDomains.siteId, ids), eq(schema.siteDomains.status, "active"), eq(schema.siteDomains.isPrimary, true))),
    db
      .select({
        siteId: schema.siteMembers.siteId,
        profile: schema.chairProfiles,
        photo: schema.files,
        userFirst: schema.users.firstName,
        userLast: schema.users.lastName,
        pageMode: schema.chairPages.mode,
        pageSlug: schema.chairPages.slug,
      })
      .from(schema.siteMembers)
      .innerJoin(schema.users, eq(schema.users.id, schema.siteMembers.userId))
      .leftJoin(schema.chairProfiles, eq(schema.chairProfiles.memberId, schema.siteMembers.id))
      .leftJoin(schema.files, eq(schema.files.id, schema.chairProfiles.photoFileId))
      .leftJoin(schema.chairPages, eq(schema.chairPages.memberId, schema.siteMembers.id))
      .where(
        and(inArray(schema.siteMembers.siteId, ids), eq(schema.siteMembers.status, "active"), inArray(schema.siteMembers.role, ["chair", "co_chair"])),
      )
      .orderBy(asc(schema.siteMembers.role), asc(schema.siteMembers.createdAt)),
  ]);

  const listed: ListedSite[] = [];
  for (const site of sites) {
    const switches = features.get(site.id);
    if (!switches?.isOn("main_listing")) continue;
    const origin = originFor(domains.find((domain) => domain.siteId === site.id)?.hostname ?? starterAddress(site.slug));
    const chairPageOn = switches.isOn("chair_page");
    const named = members
      .filter((member) => member.siteId === site.id)
      .map(({ profile, photo, userFirst, userLast, pageMode, pageSlug }) => ({
        name:
          [profile?.firstName, profile?.lastName].filter(Boolean).join(" ").trim() || [userFirst, userLast].filter(Boolean).join(" ").trim(),
        title: text(profile?.title) || DEFAULT_TITLE,
        city: text(profile?.cityState),
        photoUrl: photo && photo.visibility === "public" ? publicFilePath(photo) : null,
        about: chairLink(
          { page: pageMode && pageSlug ? { mode: pageMode, slug: pageSlug } : null, vistageUrl: webLink(profile?.vistageUrl) },
          { chairPageOn, origin },
        ),
      }))
      .filter((chair) => chair.name);
    // A site shows one chair, or two when it is set to and the feature is on: the same as its own front page.
    const chairs = named.slice(0, site.chairsMode === "co" && switches.isOn("co_chairs") ? 2 : 1);
    if (chairs.length > 0) listed.push({ siteId: site.id, siteName: site.name, origin, chairs });
  }
  return listed.sort((a, b) => a.chairs[0].name.localeCompare(b.chairs[0].name));
}
