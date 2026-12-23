import "server-only";
import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { freePageName, suggestPageName } from "@/features/chair-page/rules";
import { freePagePath, freePathFor, missingForAddress, numbered, type FreePageFacts } from "@/features/free-pages/rules";
import { platformDb, schema } from "@/server/db/client";
import { logError } from "@/server/log";
import { stripPort } from "@/server/tenancy/host";
import { findMainSite, nameAddress, primaryAddress, starterAddress } from "@/server/tenancy/sites";

/**
 * A free chair's page on the main domain: which address it has, and which
 * page an address leads to.
 *
 * The address is worked out from the chair's name and the first group
 * they lead (`freePathFor`), and settled again whenever one of those
 * changes or the account's level does. An address a page once had is kept
 * and leads on to the current one, so a link already shared never breaks
 * and is never given to somebody else.
 *
 * A free account's own addresses (its held name under the main domain,
 * and any domain it connected while it was a full account) lead here too:
 * `freeTargetFor` tells the proxy where.
 */

type Tx = Parameters<Parameters<ReturnType<typeof platformDb>["transaction"]>[0]>[0];
type Reader = ReturnType<typeof platformDb> | Tx;

const joinName = (first?: string | null, last?: string | null) => [first, last].map((part) => part?.trim()).filter(Boolean).join(" ");

/** The site's first chair, and what their address is made from. Null with no chair. */
async function factsOf(db: Reader, siteId: string): Promise<{ memberId: string; hasPage: boolean; facts: FreePageFacts } | null> {
  const [chair] = await db
    .select({ memberId: schema.siteMembers.id, userFirst: schema.users.firstName, userLast: schema.users.lastName, first: schema.chairProfiles.firstName, last: schema.chairProfiles.lastName, mode: schema.chairPages.mode })
    .from(schema.siteMembers)
    .innerJoin(schema.users, eq(schema.users.id, schema.siteMembers.userId))
    .leftJoin(schema.chairProfiles, eq(schema.chairProfiles.memberId, schema.siteMembers.id))
    .leftJoin(schema.chairPages, eq(schema.chairPages.memberId, schema.siteMembers.id))
    .where(and(eq(schema.siteMembers.siteId, siteId), eq(schema.siteMembers.status, "active"), inArray(schema.siteMembers.role, ["chair", "co_chair"])))
    .orderBy(asc(schema.siteMembers.role), asc(schema.siteMembers.createdAt))
    .limit(1);
  if (!chair) return null;
  // The first group they lead that says where it meets.
  const groups = await db
    .select({ city: schema.groups.city, state: schema.groups.state, programId: schema.groups.programId, customType: schema.groups.customType, short: schema.programs.short })
    .from(schema.groupChairs)
    .innerJoin(schema.groups, eq(schema.groups.id, schema.groupChairs.groupId))
    .leftJoin(schema.programs, eq(schema.programs.id, schema.groups.programId))
    .where(eq(schema.groupChairs.memberId, chair.memberId))
    .orderBy(asc(schema.groups.sort), asc(schema.groups.createdAt));
  const group = groups.find((one) => one.city.trim() && one.state.trim()) ?? null;
  return {
    memberId: chair.memberId,
    // "On my own site" is how a page starts; only choosing Vistage's page takes it away.
    hasPage: chair.mode !== "vistage",
    facts: {
      name: joinName(chair.first, chair.last) || joinName(chair.userFirst, chair.userLast),
      city: group?.city ?? "",
      state: group?.state ?? "",
      programId: group?.programId ?? null,
      programShort: group?.short ?? null,
      customType: group?.customType ?? null,
    },
  };
}

/** The chair whose page a free account's is, and where their group meets: what a copy of a request to them says. */
export async function freeChairOf(siteId: string): Promise<{ name: string; city: string; state: string } | null> {
  const chair = await factsOf(platformDb(), siteId);
  return chair ? { name: chair.facts.name, city: chair.facts.city, state: chair.facts.state } : null;
}

/**
 * Gives a free account's page its address, or changes it to match the
 * chair's name and group. Safe to call at any time and for any site: a
 * full account, the platform's own site, and a chair with nothing to make
 * an address from are all left as they are. Never throws: a page without
 * an address yet is not a reason to refuse the save that led here.
 */
export async function settleFreeAddress(siteId: string): Promise<void> {
  try {
    await platformDb().transaction(async (tx) => {
      const [site] = await tx.select().from(schema.sites).where(eq(schema.sites.id, siteId)).for("update");
      if (!site || site.kind !== "chair" || site.accountLevel !== "free") return;
      const chair = await factsOf(tx, siteId);
      const wanted = chair && chair.hasPage ? freePathFor(chair.facts) : null;
      const mine = await tx.select().from(schema.freePageAddresses).where(eq(schema.freePageAddresses.siteId, siteId));
      const current = mine.find((row) => row.isCurrent);
      if (!chair || !wanted) return;

      // The page itself, the first time: made as "on my own site", under the chair's name.
      const [page] = await tx.select({ id: schema.chairPages.id }).from(schema.chairPages).where(eq(schema.chairPages.memberId, chair.memberId)).limit(1);
      if (!page) {
        const taken = await tx.select({ slug: schema.chairPages.slug }).from(schema.chairPages).where(eq(schema.chairPages.siteId, siteId));
        const slug = freePageName(suggestPageName(chair.facts.name), new Set(taken.map((row) => row.slug)));
        await tx.insert(schema.chairPages).values({ siteId, memberId: chair.memberId, mode: "own", slug }).onConflictDoNothing();
      }

      // Already there, with or without a number after the name.
      if (current && current.memberId === chair.memberId && (current.path === wanted || new RegExp(`^${wanted}-\\d+$`).test(current.path))) return;

      // One at a time across the platform, so two chairs of one name never get one address.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('free_page_addresses'))`);
      const taken = await tx
        .select({ path: schema.freePageAddresses.path, siteId: schema.freePageAddresses.siteId })
        .from(schema.freePageAddresses)
        .where(sql`${schema.freePageAddresses.path} = ${wanted} or ${schema.freePageAddresses.path} like ${`${wanted}-%`}`);
      // One this site had before is its own to take back.
      let path = taken.find((row) => row.siteId === siteId && (row.path === wanted || /-\d+$/.test(row.path.slice(wanted.length))))?.path ?? null;
      for (let count = 1; !path; count += 1) {
        const candidate = numbered(wanted, count);
        if (!taken.some((row) => row.path === candidate)) path = candidate;
      }
      if (current) await tx.update(schema.freePageAddresses).set({ isCurrent: false }).where(eq(schema.freePageAddresses.id, current.id));
      const again = mine.find((row) => row.path === path);
      if (again) await tx.update(schema.freePageAddresses).set({ isCurrent: true, memberId: chair.memberId }).where(eq(schema.freePageAddresses.id, again.id));
      else await tx.insert(schema.freePageAddresses).values({ siteId, memberId: chair.memberId, path });
    });
  } catch (error) {
    logError("Settling a free page's address", error);
  }
  forgetFreePages();
}

export type FreePage = {
  siteId: string;
  memberId: string;
  /** The address asked for is an earlier one: this is where the page is now. */
  movedTo: string | null;
  /** The site's account is no longer free: its page is at an address of its own. */
  fullAccount: boolean;
};

/** The page an address under "/of/" leads to, or null. */
export async function findFreePage(path: string): Promise<FreePage | null> {
  const [row] = await platformDb()
    .select({ address: schema.freePageAddresses, level: schema.sites.accountLevel, status: schema.sites.status })
    .from(schema.freePageAddresses)
    .innerJoin(schema.sites, eq(schema.sites.id, schema.freePageAddresses.siteId))
    .where(eq(schema.freePageAddresses.path, path))
    .limit(1);
  if (!row || row.status !== "active") return null;
  let movedTo: string | null = null;
  if (!row.address.isCurrent) {
    const [now] = await platformDb()
      .select({ path: schema.freePageAddresses.path })
      .from(schema.freePageAddresses)
      .where(and(eq(schema.freePageAddresses.siteId, row.address.siteId), eq(schema.freePageAddresses.isCurrent, true)))
      .limit(1);
    if (!now) return null;
    movedTo = now.path;
  }
  return { siteId: row.address.siteId, memberId: row.address.memberId, movedTo, fullAccount: row.level !== "free" };
}

/** The address of a free account's page, without the prefix, or null while it has none. */
export async function freePathOf(siteId: string): Promise<string | null> {
  const [row] = await platformDb()
    .select({ path: schema.freePageAddresses.path })
    .from(schema.freePageAddresses)
    .innerJoin(schema.sites, eq(schema.sites.id, schema.freePageAddresses.siteId))
    .where(and(eq(schema.freePageAddresses.siteId, siteId), eq(schema.freePageAddresses.isCurrent, true), eq(schema.sites.accountLevel, "free")))
    .limit(1);
  return row?.path ?? null;
}

/** The address every free page is under: the platform's own site's, as a host. */
export async function mainAddress(): Promise<string | null> {
  const main = await findMainSite();
  return main ? primaryAddress(main) : null;
}

/** The address a chair's dashboard names at the top of each screen: their site's, or, for a free account, the main domain. */
export async function dashboardAddress(site: { id: string; slug: string; accountLevel: string }): Promise<string> {
  return (site.accountLevel === "free" ? await mainAddress() : null) ?? primaryAddress(site);
}

/** What a free chair is shown about their page's address: where it is, or what it still needs. */
export async function freeAddressFor(siteId: string): Promise<{ host: string; path: string } | { missing: string } | null> {
  await settleFreeAddress(siteId);
  const [host, path] = await Promise.all([mainAddress(), freePathOf(siteId)]);
  if (!host) return null;
  if (path) return { host, path: freePagePath(path) };
  const chair = await factsOf(platformDb(), siteId);
  if (chair && !chair.hasPage) return { missing: "Choose \"A page on my own site\" below to have a page." };
  return { missing: missingForAddress(chair?.facts ?? null) ?? "Save this screen to get your page's address." };
}

/** Every free page there is, for the main domain's page list. */
export async function listFreePages(): Promise<{ path: string; createdAt: Date }[]> {
  return platformDb()
    .select({ path: schema.freePageAddresses.path, createdAt: schema.freePageAddresses.createdAt })
    .from(schema.freePageAddresses)
    .innerJoin(schema.sites, eq(schema.sites.id, schema.freePageAddresses.siteId))
    .where(and(eq(schema.freePageAddresses.isCurrent, true), eq(schema.sites.accountLevel, "free"), eq(schema.sites.status, "active"), eq(schema.sites.kind, "chair")))
    .orderBy(asc(schema.freePageAddresses.path));
}

/* ---------- a free account's own addresses, for the proxy ---------- */

const TTL_MS = 30_000;
type Known = { byHost: Map<string, string | null>; main: string | null; at: number };
/** Kept on the process: the request proxy has its own copy of this file. */
const known = globalThis as unknown as { cagFreePages?: Known };

export function forgetFreePages() {
  known.cagFreePages = undefined;
}

async function read(): Promise<Known> {
  const sites = await platformDb()
    .select({ id: schema.sites.id, slug: schema.sites.slug, path: schema.freePageAddresses.path })
    .from(schema.sites)
    .leftJoin(schema.freePageAddresses, and(eq(schema.freePageAddresses.siteId, schema.sites.id), eq(schema.freePageAddresses.isCurrent, true)))
    .where(and(eq(schema.sites.accountLevel, "free"), eq(schema.sites.kind, "chair"), eq(schema.sites.status, "active")));
  const byHost = new Map<string, string | null>();
  for (const site of sites) byHost.set(stripPort(starterAddress(site.slug)), site.path);
  if (sites.length > 0) {
    // Names it took under the root domain while it was a full account lead to its page too.
    const names = await platformDb()
      .select({ label: schema.siteAddresses.label, siteId: schema.siteAddresses.siteId })
      .from(schema.siteAddresses)
      .where(and(inArray(schema.siteAddresses.siteId, sites.map((site) => site.id)), isNotNull(schema.siteAddresses.label)));
    for (const name of names) byHost.set(stripPort(nameAddress(name.label!)), sites.find((site) => site.id === name.siteId)?.path ?? null);
    const domains = await platformDb()
      .select({ hostname: schema.siteDomains.hostname, siteId: schema.siteDomains.siteId })
      .from(schema.siteDomains)
      .where(and(inArray(schema.siteDomains.siteId, sites.map((site) => site.id)), eq(schema.siteDomains.status, "active")));
    for (const domain of domains) byHost.set(domain.hostname, sites.find((site) => site.id === domain.siteId)?.path ?? null);
  }
  return { byHost, main: await mainAddress(), at: Date.now() };
}

/**
 * Where a request to one of a free account's own addresses is sent: its
 * page on the main domain, as a host and a path. Null for every other
 * address, and for a free account whose page has no address yet (which
 * then shows nothing).
 */
export async function freeTargetFor(host: string): Promise<{ host: string; path: string } | null> {
  let all = known.cagFreePages;
  if (!all || Date.now() - all.at > TTL_MS) {
    try {
      all = await read();
    } catch (error) {
      // Every site's visitors pass through here: a failed look must not stop them.
      logError("Looking up free accounts' addresses", error);
      all = all ?? { byHost: new Map(), main: null, at: Date.now() };
    }
    known.cagFreePages = all;
  }
  const path = all.byHost.get(stripPort(host));
  return path && all.main ? { host: all.main, path: freePagePath(path) } : null;
}

/** True for an address of a free account, whether or not its page has an address yet. */
export async function isFreeAccountHost(host: string): Promise<boolean> {
  await freeTargetFor(host);
  return known.cagFreePages?.byHost.has(stripPort(host)) ?? false;
}
