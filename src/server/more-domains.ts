import "server-only";
import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import { internalNameProblem } from "@/features/addresses/rules";
import { recordAudit } from "@/server/audit";
import { NotAllowedError } from "@/server/auth/guards";
import type { Viewer } from "@/server/auth/viewer";
import { platformDb, schema, siteDb } from "@/server/db/client";
import { env } from "@/server/env";
import { forgetFreePages } from "@/server/free-pages";
import { checkSlug, slugify, slugProblemMessage } from "@/server/tenancy/slugs";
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
import { forgetSiteCache, nameAddress, starterAddress } from "@/server/tenancy/sites";

/**
 * Every address a chair's site answers on beyond its first domain: a
 * second and third domain, names under the platform's root domain (a
 * group's or a city's, and one for each chair's own page), which address
 * is the main one, and what each one shows. Three switches the super
 * admin keeps decide what a chair may do here, and every function asks
 * them.
 *
 *   More than one domain        add a second and third domain
 *   Different pages per domain  let a domain show a chair's own page
 *   Group and chair addresses   add names under the root domain, and let
 *                               a name or the starter address show a
 *                               chair's own page
 *
 * A switch that goes off takes nothing away from visitors who know an
 * address: it keeps answering, with the whole site, and can be removed.
 *
 * A name belongs to the first site that takes it. Only the super admin
 * moves one to another site (`moveSiteName`).
 */

export type SiteAddressView = {
  id: string;
  /** The domain without "www", or the name or starter address in full. */
  name: string;
  kind: "domain" | "name" | "starter";
  starter: boolean;
  isMain: boolean;
  connected: boolean;
  /** The domain on the Domain card, whose records are shown there. */
  first: boolean;
  managedByPlatform: boolean;
  records: DomainRecordView[];
  /** The chair whose own page it shows. Null for the whole site. */
  showsMemberId: string | null;
  /** Whether the chair may choose what this one shows. */
  mayChooseShows: boolean;
  /** Whether it can be made the main address as things stand. */
  mayBeMain: boolean;
};

export type MoreDomainsView = {
  addresses: SiteAddressView[];
  /** The switch is on and there is room for another domain. */
  mayAdd: boolean;
  mayChooseMain: boolean;
  /** The chairs whose page an address may show, while a switch for it is on. */
  chairs: { memberId: string; name: string }[] | null;
  /** Names under the root domain: null while the switch is off or the account has none of its own. */
  names: {
    root: string;
    /** There is room for another name for the whole site. */
    mayAddForSite: boolean;
    /** Chairs with a page and no address of their own yet, each with the name suggested for it. */
    forChairs: { memberId: string; name: string; label: string }[];
  } | null;
};

/** Names for the whole site: a group's or a city's. Each chair may also have one for their own page. */
export const MOST_SITE_NAMES = 3;
const NAME_PLACES = [4, 5, 6, 7, 8, 9];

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

/** The name suggested for a chair's own page: their name, or their name and city when another site holds it. */
async function suggestChairLabel(siteId: string, memberId: string, name: string): Promise<string> {
  const base = slugify(name);
  if (base && !checkSlug(base) && (await nameIsFree(base))) return base;
  const [group] = await siteDb(siteId, (tx) =>
    tx
      .select({ city: schema.groups.city })
      .from(schema.groupChairs)
      .innerJoin(schema.groups, eq(schema.groups.id, schema.groupChairs.groupId))
      .where(eq(schema.groupChairs.memberId, memberId))
      .orderBy(asc(schema.groups.sort))
      .limit(1),
  );
  const withCity = slugify(`${name} ${group?.city ?? ""}`);
  if (withCity !== base && !checkSlug(withCity) && (await nameIsFree(withCity))) return withCity;
  for (let count = 2; count < 50; count += 1) {
    const numbered = slugify(`${name} ${count}`);
    if (!checkSlug(numbered) && (await nameIsFree(numbered))) return numbered;
  }
  return "";
}

/** True when no site's own address and no other name is this one. */
async function nameIsFree(label: string): Promise<boolean> {
  const db = platformDb();
  const [site] = await db.select({ id: schema.sites.id }).from(schema.sites).where(eq(schema.sites.slug, label)).limit(1);
  if (site) return false;
  const [name] = await db.select({ id: schema.siteAddresses.id }).from(schema.siteAddresses).where(eq(schema.siteAddresses.label, label)).limit(1);
  return !name;
}

/** What the More addresses card shows. Null when no switch for it is on and there is one domain at most: there is no card. */
export async function loadMoreDomains(site: { id: string; slug: string }, features: Pick<SiteFeatures, "isOn">): Promise<MoreDomainsView | null> {
  const [domains, addresses] = await Promise.all([
    loadDomains(site.id),
    siteDb(site.id, (tx) => tx.select().from(schema.siteAddresses).where(eq(schema.siteAddresses.siteId, site.id)).orderBy(asc(schema.siteAddresses.position))),
  ]);
  const more = features.isOn("more_domains");
  const pages = mayShowPages(features);
  const namesOn = features.isOn("site_names");
  const named = addresses.filter((address) => address.label);
  if (!more && !pages && !namesOn && domains.length < 2 && named.length === 0) return null;
  const starter = addresses.find((address) => address.position === 0);
  const namePages = features.isOn("chair_page") && (pages || namesOn);
  const chairs = namePages ? await chairsWithPages(site.id) : null;
  // The starter address is the main one only while nothing else is: a connected domain that shows the whole site takes over from it.
  const wholeSiteDomain = domains.some((domain) => isConnected(domain) && domain.address?.shows !== "chair_page");
  const mayChooseMain = more || namesOn;
  const taken = new Set(addresses.filter((address) => address.shows === "chair_page" && address.memberId).map((address) => address.memberId!));
  return {
    addresses: [
      ...domains.flatMap((domain, index) =>
        domain.address
          ? [
              {
                id: domain.address.id,
                name: domain.base,
                kind: "domain" as const,
                starter: false,
                isMain: domain.address.isMain,
                connected: isConnected(domain),
                first: index === 0,
                managedByPlatform: domain.rows.some(isPlatformManaged),
                records: recordViews(domain.rows),
                showsMemberId: domain.address.shows === "chair_page" ? domain.address.memberId : null,
                mayChooseShows: pages,
                mayBeMain: more && isConnected(domain) && domain.address.shows !== "chair_page",
              },
            ]
          : [],
      ),
      ...named.map((address) => ({
        id: address.id,
        name: nameAddress(address.label!),
        kind: "name" as const,
        starter: false,
        isMain: address.isMain,
        connected: true,
        first: false,
        managedByPlatform: false,
        records: [],
        showsMemberId: address.shows === "chair_page" ? address.memberId : null,
        mayChooseShows: namePages,
        mayBeMain: namesOn && address.shows !== "chair_page",
      })),
      ...(starter
        ? [
            {
              id: starter.id,
              name: starterAddress(site.slug),
              kind: "starter" as const,
              starter: true,
              isMain: starter.isMain,
              connected: true,
              first: false,
              managedByPlatform: false,
              records: [],
              showsMemberId: starter.shows === "chair_page" ? starter.memberId : null,
              mayChooseShows: namePages,
              mayBeMain: namesOn && starter.shows !== "chair_page" && !wholeSiteDomain,
            },
          ]
        : []),
    ],
    mayAdd: more && domains.length < MOST_DOMAINS,
    mayChooseMain,
    chairs,
    names: namesOn
      ? {
          root: env().PLATFORM_ROOT_DOMAIN,
          mayAddForSite: named.filter((address) => address.shows !== "chair_page").length < MOST_SITE_NAMES && named.length < NAME_PLACES.length,
          forChairs:
            chairs && named.length < NAME_PLACES.length
              ? (
                  await Promise.all(
                    chairs.filter((chair) => !taken.has(chair.memberId)).map(async (chair) => ({ ...chair, label: await suggestChairLabel(site.id, chair.memberId, chair.name) })),
                  )
                ).filter((chair) => chair.label)
              : [],
        }
      : null,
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

const NO_NAMES = "Group and chair addresses are not switched on for your site. Ask your super admin.";
const namesOn = (features: SiteFeatures) => features.isOn("site_names");
/** A name or the starter address may show a chair's page with either switch; a domain only with its own. */
const mayShowOn = (features: SiteFeatures, address: { position: number }) =>
  features.isOn("chair_page") && (features.isOn("domain_pages") || (features.isOn("site_names") && (address.position === 0 || address.position > MOST_DOMAINS)));
const addressName = (site: { slug: string }, address: { baseDomain: string | null; label: string | null }) =>
  address.baseDomain ?? (address.label ? nameAddress(address.label) : starterAddress(site.slug));

/** "Make main": the address every page names as its real one, and search engines list. */
export async function makeMainDomain(input: { site: { id: string; slug: string }; addressId: string; actorUserId: string }): Promise<void> {
  const { site, addressId, actorUserId } = input;
  const features = await getSiteFeatures(site.id);
  const [domains, addresses] = await Promise.all([loadDomains(site.id), siteDb(site.id, (tx) => tx.select().from(schema.siteAddresses).where(eq(schema.siteAddresses.siteId, site.id)))]);
  const address = addresses.find((one) => one.id === addressId);
  if (!address) throw new DomainError("That domain is no longer on your site.");
  const chosen = domains.find((domain) => domain.address?.id === addressId) ?? null;
  if (chosen) {
    if (!features.isOn("more_domains")) throw new DomainError(NO_MORE);
    if (!isConnected(chosen)) throw new DomainError(`${chosen.base} is not connected yet. Add its records first.`);
  } else {
    // A name under the root domain, or the starter address.
    if (!namesOn(features)) throw new DomainError(NO_NAMES);
    // A connected domain that shows the whole site takes over from the starter address by itself, so that choice would not hold.
    if (address.position === 0 && domains.some((domain) => isConnected(domain) && domain.address?.shows !== "chair_page")) {
      throw new DomainError("Your own domain is your main address while it is connected. Make a name the main one, or remove the domain.");
    }
  }
  if (address.shows === "chair_page") throw new DomainError("The main domain shows the whole site. Let this one show the whole site first.");
  await siteDb(site.id, async (tx) => {
    await setPrimaryHostname(tx, domains, chosen);
    await setMainAddress(tx, site.id, addressId);
    await recordAudit({ siteId: site.id, actorUserId, action: "domain.main_changed", targetType: "domain", targetId: addressName(site, address) }, tx);
  });
  forgetSiteCache();
}

/** What one address shows: the whole site, or one chair's own page. */
export async function setAddressShows(input: { site: { id: string; slug: string }; addressId: string; memberId: string | null; actorUserId: string }): Promise<void> {
  const { site, addressId, memberId, actorUserId } = input;
  const features = await getSiteFeatures(site.id);
  const chair = memberId ? (await chairsWithPages(site.id)).find((one) => one.memberId === memberId) : null;
  await siteDb(site.id, async (tx) => {
    const addresses = await tx.select().from(schema.siteAddresses).where(eq(schema.siteAddresses.siteId, site.id));
    const address = addresses.find((one) => one.id === addressId);
    if (!address) throw new DomainError("That address is no longer on your site.");
    // Going back to the whole site is always open.
    if (memberId && !mayShowOn(features, address)) throw new DomainError(address.position >= 1 && address.position <= MOST_DOMAINS ? NO_PAGES : NO_NAMES);
    if (memberId && !chair) throw new DomainError("That chair has no page of their own on your site yet. Save it on Chair page first.");
    if (memberId && address.isMain) throw new DomainError("The main address shows the whole site. Make another domain the main one first.");
    const other = memberId ? addresses.find((one) => one.id !== addressId && one.shows === "chair_page" && one.memberId === memberId) : undefined;
    if (other) throw new DomainError(`${chair!.name}'s page is already on ${addressName(site, other)}. A page has one address.`);
    await tx.update(schema.siteAddresses).set({ shows: memberId ? "chair_page" : "site", memberId }).where(eq(schema.siteAddresses.id, addressId));
    await recordAudit(
      { siteId: site.id, actorUserId, action: "domain.shows_changed", targetType: "domain", targetId: addressName(site, address), metadata: { shows: memberId ? "chair_page" : "site", memberId } },
      tx,
    );
  });
  forgetSiteCache();
  forgetFreePages();
  // A connected domain that shows the whole site again is the main one, when the starter address was standing in.
  if (!memberId) await settleMain(site.id, actorUserId);
}

/* ---------- names under the root domain ---------- */

const NAME_TAKEN = "Another site already has that name. Try adding a word, such as your group type or your state.";

function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth += 1) {
    if ((current as { code?: string }).code === "23505") return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/** What is wrong with a name somebody typed, in plain words, or null. */
function nameProblem(site: { slug: string }, label: string): string | null {
  const problem = checkSlug(label);
  if (problem) return problem === "reserved" ? "That name is reserved. Choose another." : slugProblemMessage(problem).replace("for the site address", "").replace("the site address name", "the name");
  if (label === site.slug) return "That is already your site's own address.";
  return internalNameProblem(label);
}

/**
 * "Add": a name under the root domain, for the whole site (a group's or a
 * city's) or for one chair's own page. It belongs to the first site that
 * takes it.
 */
export async function addSiteName(input: { site: { id: string; slug: string }; label: string; memberId: string | null; actorUserId: string }): Promise<string> {
  const { site, memberId, actorUserId } = input;
  const features = await getSiteFeatures(site.id);
  if (!namesOn(features)) throw new DomainError(NO_NAMES);
  const label = input.label.trim().toLowerCase().replace(new RegExp(`\\.${env().PLATFORM_ROOT_DOMAIN.replace(/\./g, "\\.")}$`), "");
  const problem = nameProblem(site, label);
  if (problem) throw new DomainError(problem);
  if (memberId && !features.isOn("chair_page")) throw new DomainError("Chair page is not switched on for your site.");
  const chair = memberId ? (await chairsWithPages(site.id)).find((one) => one.memberId === memberId) : null;
  if (memberId && !chair) throw new DomainError("That chair has no page of their own on your site yet. Save it on Chair page first.");
  try {
    await siteDb(site.id, async (tx) => {
      // One at a time for the site, so two people adding at once never share a place.
      await tx.select({ id: schema.sites.id }).from(schema.sites).where(eq(schema.sites.id, site.id)).for("update");
      const addresses = await tx.select().from(schema.siteAddresses).where(eq(schema.siteAddresses.siteId, site.id));
      const names = addresses.filter((address) => address.label);
      const place = NAME_PLACES.find((candidate) => !addresses.some((address) => address.position === candidate));
      if (!memberId && names.filter((address) => address.shows !== "chair_page").length >= MOST_SITE_NAMES) {
        throw new DomainError("Your site has three names for the whole site, which is the most it can have. Remove one first.");
      }
      if (place === undefined) throw new DomainError("Your site has as many names as it can have. Remove one first.");
      const other = memberId ? addresses.find((address) => address.shows === "chair_page" && address.memberId === memberId) : undefined;
      if (other) throw new DomainError(`${chair!.name}'s page is already on ${addressName(site, other)}. A page has one address.`);
      await tx.insert(schema.siteAddresses).values({ siteId: site.id, position: place, label, shows: memberId ? "chair_page" : "site", memberId });
      await recordAudit({ siteId: site.id, actorUserId, action: "name.added", targetType: "name", targetId: label, metadata: { shows: memberId ? "chair_page" : "site", memberId } }, tx);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new DomainError(NAME_TAKEN);
    throw error;
  }
  forgetSiteCache();
  forgetFreePages();
  return nameAddress(label);
}

/** "Remove": lets a name go. Anyone may take it afterwards. */
export async function removeSiteName(input: { site: { id: string; slug: string }; addressId: string; actorUserId: string }): Promise<void> {
  const { site, addressId, actorUserId } = input;
  await siteDb(site.id, async (tx) => {
    const [address] = await tx.select().from(schema.siteAddresses).where(and(eq(schema.siteAddresses.siteId, site.id), eq(schema.siteAddresses.id, addressId)));
    if (!address?.label) throw new DomainError("That name is no longer on your site.");
    await tx.delete(schema.siteAddresses).where(eq(schema.siteAddresses.id, address.id));
    // A site always has a main address: with its main name gone, its starter address, showing the whole site.
    if (address.isMain) await setMainAddress(tx, site.id, null);
    await recordAudit({ siteId: site.id, actorUserId, action: "name.removed", targetType: "name", targetId: address.label }, tx);
  });
  forgetSiteCache();
  forgetFreePages();
  // A connected domain of its own takes over from the starter address.
  await settleMain(site.id, actorUserId);
}

export type HeldName = { id: string; label: string; address: string; siteId: string; siteName: string; siteSlug: string; shows: "site" | "chair_page"; isMain: boolean };

/** Every name any site holds, for the super admin. */
export async function listHeldNames(viewer: Pick<Viewer, "isSuperAdmin">): Promise<HeldName[]> {
  if (!viewer.isSuperAdmin) throw new NotAllowedError();
  const rows = await platformDb()
    .select({ address: schema.siteAddresses, site: schema.sites })
    .from(schema.siteAddresses)
    .innerJoin(schema.sites, eq(schema.sites.id, schema.siteAddresses.siteId))
    .where(isNotNull(schema.siteAddresses.label))
    .orderBy(asc(schema.siteAddresses.label));
  return rows.map(({ address, site }) => ({ id: address.id, label: address.label!, address: nameAddress(address.label!), siteId: site.id, siteName: site.name, siteSlug: site.slug, shows: address.shows, isMain: address.isMain }));
}

/**
 * Moves a name from the site that holds it to another. Only the super
 * admin: a name belongs to the first site that took it until they say
 * otherwise. It arrives showing the whole site, and not as the main
 * address; the site it left goes back to its own domain or starter address.
 */
export async function moveSiteName(viewer: Pick<Viewer, "isSuperAdmin" | "userId">, input: { addressId: string; toSiteId: string }): Promise<{ label: string; from: string; to: string }> {
  if (!viewer.isSuperAdmin) throw new NotAllowedError();
  const moved = await platformDb().transaction(async (tx) => {
    const [address] = await tx.select().from(schema.siteAddresses).where(eq(schema.siteAddresses.id, input.addressId)).for("update");
    if (!address?.label) throw new DomainError("That name is no longer held by any site.");
    if (address.siteId === input.toSiteId) throw new DomainError("That site already holds the name.");
    const [from] = await tx.select().from(schema.sites).where(eq(schema.sites.id, address.siteId));
    const [to] = await tx.select().from(schema.sites).where(eq(schema.sites.id, input.toSiteId)).for("update");
    if (!to || to.kind !== "chair") throw new DomainError("Choose a chair site.");
    if (to.accountLevel === "free") throw new DomainError(`${to.name} has a free account, which has no address of its own. Change its level first.`);
    const there = await tx.select({ position: schema.siteAddresses.position }).from(schema.siteAddresses).where(eq(schema.siteAddresses.siteId, to.id));
    const place = NAME_PLACES.find((candidate) => !there.some((row) => row.position === candidate));
    if (place === undefined) throw new DomainError(`${to.name} has as many names as it can have.`);
    await tx.update(schema.siteAddresses).set({ siteId: to.id, position: place, isMain: false, shows: "site", memberId: null }).where(eq(schema.siteAddresses.id, address.id));
    // The site it left always has a main address: its starter address, until its own domain is looked at again.
    if (address.isMain) await tx.update(schema.siteAddresses).set({ isMain: true, shows: "site", memberId: null }).where(and(eq(schema.siteAddresses.siteId, from.id), eq(schema.siteAddresses.position, 0)));
    for (const [siteId, action] of [
      [from.id, "name.moved_away"],
      [to.id, "name.moved_here"],
    ] as const) {
      await recordAudit({ siteId, actorUserId: viewer.userId, action, targetType: "name", targetId: address.label, metadata: { from: from.slug, to: to.slug } }, tx);
    }
    return { label: address.label, from, to };
  });
  forgetSiteCache();
  forgetFreePages();
  await settleMain(moved.from.id, viewer.userId);
  return { label: moved.label, from: moved.from.name, to: moved.to.name };
}

/** True when people can have reached the site on more than one of its chair's domains, so the board says which. */
export async function hasSeveralDomains(siteId: string): Promise<boolean> {
  return (await loadDomains(siteId)).length > 1;
}
