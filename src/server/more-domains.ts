import "server-only";
import { asc, eq, inArray } from "drizzle-orm";
import { recordAudit } from "@/server/audit";
import { schema, siteDb } from "@/server/db/client";
import {
  DomainError,
  isConnected,
  isPlatformManaged,
  loadDomains,
  MOST_DOMAINS,
  parseDomain,
  recordViews,
  registerDomain,
  setMainAddress,
  setPrimaryHostname,
  settleMain,
  type DomainRecordView,
} from "@/server/domains";
import { getSiteFeatures, type SiteFeatures } from "@/server/features";
import { forgetSiteCache, starterAddress } from "@/server/tenancy/sites";

/**
 * More than one domain on a chair's site: the second and third, which one
 * is the main one, and what each one shows. Two switches the super admin
 * keeps decide what a chair may do here, and every function asks them.
 *
 *   More than one domain        add a second and third, choose the main one
 *   Different pages per domain  let one show a chair's own page
 *
 * A switch that goes off takes nothing away from visitors who know a
 * domain: it keeps answering, with the whole site, and can be removed.
 */

export type SiteAddressView = {
  id: string;
  /** The domain without "www", or the starter address in full. */
  name: string;
  starter: boolean;
  isMain: boolean;
  connected: boolean;
  /** The domain on the Domain card, whose records are shown there. */
  first: boolean;
  managedByPlatform: boolean;
  records: DomainRecordView[];
  /** The chair whose own page it shows. Null for the whole site. */
  showsMemberId: string | null;
};

export type MoreDomainsView = {
  addresses: SiteAddressView[];
  /** The switch is on and there is room for another domain. */
  mayAdd: boolean;
  mayChooseMain: boolean;
  /** The chairs whose page a domain may show, while the switch for it is on. */
  chairs: { memberId: string; name: string }[] | null;
};

const mayShowPages = (features: Pick<SiteFeatures, "isOn">) => features.isOn("domain_pages") && features.isOn("chair_page");

/** The chairs who have a page of their own on the site. */
async function chairsWithPages(siteId: string): Promise<{ memberId: string; name: string }[]> {
  return siteDb(siteId, async (tx) => {
    const rows = await tx
      .select({ member: schema.siteMembers, user: schema.users, profile: schema.chairProfiles, mode: schema.chairPages.mode })
      .from(schema.siteMembers)
      .innerJoin(schema.users, eq(schema.users.id, schema.siteMembers.userId))
      .innerJoin(schema.chairPages, eq(schema.chairPages.memberId, schema.siteMembers.id))
      .leftJoin(schema.chairProfiles, eq(schema.chairProfiles.memberId, schema.siteMembers.id))
      .where(inArray(schema.siteMembers.role, ["chair", "co_chair"]))
      .orderBy(asc(schema.siteMembers.createdAt));
    return rows
      .filter((row) => row.member.status === "active" && row.mode === "own")
      .map((row) => ({
        memberId: row.member.id,
        name: [row.profile?.firstName ?? row.user.firstName, row.profile?.lastName ?? row.user.lastName].map((part) => part?.trim()).filter(Boolean).join(" "),
      }))
      .filter((chair) => chair.name);
  });
}

/** What the More domains card shows. Null when both switches are off and there is one domain at most: there is no card. */
export async function loadMoreDomains(site: { id: string; slug: string }, features: Pick<SiteFeatures, "isOn">): Promise<MoreDomainsView | null> {
  const [domains, addresses] = await Promise.all([
    loadDomains(site.id),
    siteDb(site.id, (tx) => tx.select().from(schema.siteAddresses).where(eq(schema.siteAddresses.siteId, site.id)).orderBy(asc(schema.siteAddresses.position))),
  ]);
  const more = features.isOn("more_domains");
  const pages = mayShowPages(features);
  if (!more && !pages && domains.length < 2) return null;
  const starter = addresses.find((address) => address.position === 0);
  return {
    addresses: [
      ...domains.flatMap((domain, index) =>
        domain.address
          ? [
              {
                id: domain.address.id,
                name: domain.base,
                starter: false,
                isMain: domain.address.isMain,
                connected: isConnected(domain),
                first: index === 0,
                managedByPlatform: domain.rows.some(isPlatformManaged),
                records: recordViews(domain.rows),
                showsMemberId: domain.address.shows === "chair_page" ? domain.address.memberId : null,
              },
            ]
          : [],
      ),
      ...(starter
        ? [
            {
              id: starter.id,
              name: starterAddress(site.slug),
              starter: true,
              isMain: starter.isMain,
              connected: true,
              first: false,
              managedByPlatform: false,
              records: [],
              showsMemberId: starter.shows === "chair_page" ? starter.memberId : null,
            },
          ]
        : []),
    ],
    mayAdd: more && domains.length < MOST_DOMAINS,
    mayChooseMain: more,
    chairs: pages ? await chairsWithPages(site.id) : null,
  };
}

async function assertSwitchedOn(siteId: string, may: (features: SiteFeatures) => boolean, message: string): Promise<void> {
  if (!may(await getSiteFeatures(siteId))) throw new DomainError(message);
}

const NO_MORE = "More than one domain is not switched on for your site. Ask your super admin.";
const NO_PAGES = "Different pages per domain is not switched on for your site. Ask your super admin.";

/** "Add domain": a second or third one, beside those the site has. */
export async function addSiteDomain(input: { site: { id: string; slug: string }; domain: string; actorUserId: string }): Promise<void> {
  await assertSwitchedOn(input.site.id, (features) => features.isOn("more_domains"), NO_MORE);
  await registerDomain(input.site, parseDomain(input.domain), input.actorUserId, { beside: true });
}

/** "Make main": the address every page names as its real one, and search engines list. */
export async function makeMainDomain(input: { site: { id: string }; addressId: string; actorUserId: string }): Promise<void> {
  const { site, addressId, actorUserId } = input;
  await assertSwitchedOn(site.id, (features) => features.isOn("more_domains"), NO_MORE);
  const domains = await loadDomains(site.id);
  const chosen = domains.find((domain) => domain.address?.id === addressId);
  if (!chosen) throw new DomainError("That domain is no longer on your site.");
  if (!isConnected(chosen)) throw new DomainError(`${chosen.base} is not connected yet. Add its records first.`);
  if (chosen.address!.shows === "chair_page") throw new DomainError("The main domain shows the whole site. Let this one show the whole site first.");
  await siteDb(site.id, async (tx) => {
    await setPrimaryHostname(tx, domains, chosen);
    await setMainAddress(tx, site.id, addressId);
    await recordAudit({ siteId: site.id, actorUserId, action: "domain.main_changed", targetType: "domain", targetId: chosen.base }, tx);
  });
  forgetSiteCache();
}

/** What one address shows: the whole site, or one chair's own page. */
export async function setAddressShows(input: { site: { id: string; slug: string }; addressId: string; memberId: string | null; actorUserId: string }): Promise<void> {
  const { site, addressId, memberId, actorUserId } = input;
  // Going back to the whole site is always open.
  if (memberId) await assertSwitchedOn(site.id, mayShowPages, NO_PAGES);
  const chair = memberId ? (await chairsWithPages(site.id)).find((one) => one.memberId === memberId) : null;
  if (memberId && !chair) throw new DomainError("That chair has no page of their own on your site yet. Save it on Chair page first.");
  await siteDb(site.id, async (tx) => {
    const addresses = await tx.select().from(schema.siteAddresses).where(eq(schema.siteAddresses.siteId, site.id));
    const address = addresses.find((one) => one.id === addressId);
    if (!address) throw new DomainError("That address is no longer on your site.");
    if (memberId && address.isMain) throw new DomainError("The main address shows the whole site. Make another domain the main one first.");
    const other = memberId ? addresses.find((one) => one.id !== addressId && one.shows === "chair_page" && one.memberId === memberId) : undefined;
    if (other) throw new DomainError(`${chair!.name}'s page is already on ${other.baseDomain ?? starterAddress(site.slug)}. A page has one address.`);
    await tx.update(schema.siteAddresses).set({ shows: memberId ? "chair_page" : "site", memberId }).where(eq(schema.siteAddresses.id, addressId));
    await recordAudit(
      { siteId: site.id, actorUserId, action: "domain.shows_changed", targetType: "domain", targetId: address.baseDomain ?? "starter", metadata: { shows: memberId ? "chair_page" : "site", memberId } },
      tx,
    );
  });
  forgetSiteCache();
  // A connected domain that shows the whole site again is the main one, when the starter address was standing in.
  if (!memberId) await settleMain(site.id, actorUserId);
}

/** True when people can have reached the site on more than one of its chair's domains, so the board says which. */
export async function hasSeveralDomains(siteId: string): Promise<boolean> {
  return (await loadDomains(siteId)).length > 1;
}
