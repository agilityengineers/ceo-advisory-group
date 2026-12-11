import "server-only";
import { eq } from "drizzle-orm";
import { chairLink, type ChairLink } from "@/features/chair-page/links";
import { loadPublicChairs } from "@/features/front-page/chairs";
import { publicOrigin } from "@/features/front-page/metadata";
import { schema, siteDb } from "@/server/db/client";
import { getSiteFeatures } from "@/server/features";
import { publicFilePath } from "@/server/files";
import type { PublicEvent } from "./store";

/**
 * "Hosted by" on an event page: the site's own chairs ticked under Hosts,
 * then the chairs from other groups who co-host it. Each name is printed
 * with ChairNameLink: the site's chairs link as they do everywhere on the
 * site, and a co-host links to the chair page on their own site, when that
 * page is public there.
 */

export type EventHost = {
  name: string;
  title: string;
  photoUrl: string | null;
  about: ChairLink | null;
  /** A chair or co-chair of this site, as opposed to a co-host from another group. */
  ownSite: boolean;
};

const DEFAULT_TITLE = "Vistage Chair";

/** A co-host as their own site shows them. Read through that site's own door. */
async function fromHomeSite(coHost: PublicEvent["coHosts"][number]): Promise<EventHost> {
  const plain: EventHost = { name: coHost.name, title: DEFAULT_TITLE, photoUrl: null, about: null, ownSite: false };
  if (!coHost.homeSiteId || !coHost.homeMemberId) return plain;
  const { homeSiteId, homeMemberId } = coHost;
  const found = await siteDb(homeSiteId, async (tx) => {
    const site = (await tx.select({ id: schema.sites.id, slug: schema.sites.slug, status: schema.sites.status }).from(schema.sites).limit(1))[0];
    const profile = (
      await tx
        .select({ profile: schema.chairProfiles, photo: schema.files, pageMode: schema.chairPages.mode, pageSlug: schema.chairPages.slug, status: schema.siteMembers.status })
        .from(schema.siteMembers)
        .leftJoin(schema.chairProfiles, eq(schema.chairProfiles.memberId, schema.siteMembers.id))
        .leftJoin(schema.files, eq(schema.files.id, schema.chairProfiles.photoFileId))
        .leftJoin(schema.chairPages, eq(schema.chairPages.memberId, schema.siteMembers.id))
        .where(eq(schema.siteMembers.id, homeMemberId))
        .limit(1)
    )[0];
    return site && profile ? { site, ...profile } : null;
  });
  if (!found || found.site.status !== "active" || found.status !== "active") return plain;
  const name = [found.profile?.firstName, found.profile?.lastName].filter(Boolean).join(" ").trim() || coHost.name;
  const features = await getSiteFeatures(found.site.id);
  const about = chairLink(
    { page: found.pageMode && found.pageSlug ? { mode: found.pageMode, slug: found.pageSlug } : null, vistageUrl: found.profile?.vistageUrl },
    { chairPageOn: features.isOn("chair_page"), origin: await publicOrigin(found.site) },
  );
  return {
    name,
    title: found.profile?.title?.trim() || DEFAULT_TITLE,
    photoUrl: found.photo && found.photo.visibility === "public" ? publicFilePath(found.photo) : null,
    about,
    ownSite: false,
  };
}

export async function loadEventHosts(site: { id: string }, event: Pick<PublicEvent, "doc" | "coHosts">, options: { chairPageOn: boolean; origin?: string }): Promise<EventHost[]> {
  const chairs = await loadPublicChairs(site.id);
  const own = event.doc.hostMemberIds.flatMap((memberId): EventHost[] => {
    const chair = chairs.find((candidate) => candidate.memberId === memberId);
    if (!chair) return [];
    return [{ name: chair.name, title: chair.title, photoUrl: chair.photoUrl, about: chairLink(chair, options), ownSite: true }];
  });
  const others = await Promise.all(event.coHosts.map(fromHomeSite));
  return [...own, ...others];
}

/** "Vistage Chair" for one host, "Vistage Co-Chairs" for a site's own two, "Vistage Chairs" for any other group of hosts. */
export function hostsTitle(hosts: EventHost[]): string {
  if (hosts.length === 1) return hosts[0].title;
  if (hosts.length === 2 && hosts.every((host) => host.ownSite)) return "Vistage Co-Chairs";
  return "Vistage Chairs";
}
