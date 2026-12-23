import "server-only";
import { and, eq, isNotNull } from "drizzle-orm";
import { getSiteFeatures } from "@/server/features";
import { platformDb, schema } from "@/server/db/client";
import { logError } from "@/server/log";
import { stripPort } from "./host";
import { nameAddress, primaryAddress, starterAddress } from "./sites";

/**
 * Addresses that show one chair's own page in place of the whole site.
 *
 * Such an address has the chair's page at its front door, and the request
 * form, and nothing else: every other page has one address, the site's
 * main one, and a visitor who asks for it here is sent on to it. The
 * chair's page in turn has this address and no other.
 *
 * It counts only while the super admin has the switch for it on: for a
 * domain, "Different pages per domain"; for a name under the root domain
 * or the starter address, that or "Group and chair addresses". Off, every
 * address shows the whole site again.
 */

export type OwnPageAddress = {
  siteId: string;
  siteSlug: string;
  memberId: string;
  /** The address the page is listed under. */
  address: string;
  /** Every connected form of it: with and without "www". */
  hostnames: string[];
};

const TTL_MS = 30_000;
type Known = { all: OwnPageAddress[]; at: number };
/** Kept on the process, not in this file: the request proxy has its own copy of the file. `forgetSiteCache` clears it. */
const known = globalThis as unknown as { cagOwnPages?: Known };

/** All of them, read together: there are few, and the proxy asks about every address. */
async function all(): Promise<OwnPageAddress[]> {
  const last = known.cagOwnPages;
  if (last && Date.now() - last.at < TTL_MS) return last.all;
  let found = last?.all ?? [];
  try {
    found = await read();
  } catch (error) {
    // Every site's visitors pass through here: a failed look must not stop them.
    logError("Looking up which addresses show a chair's own page", error);
  }
  known.cagOwnPages = { all: found, at: Date.now() };
  return found;
}

async function read(): Promise<OwnPageAddress[]> {
  const rows = await platformDb()
    .select({ address: schema.siteAddresses, slug: schema.sites.slug, hostname: schema.siteDomains.hostname, status: schema.siteDomains.status })
    .from(schema.siteAddresses)
    .innerJoin(schema.sites, eq(schema.sites.id, schema.siteAddresses.siteId))
    .leftJoin(schema.siteDomains, eq(schema.siteDomains.siteAddressId, schema.siteAddresses.id))
    .where(
      and(
        eq(schema.siteAddresses.shows, "chair_page"),
        eq(schema.siteAddresses.isMain, false),
        isNotNull(schema.siteAddresses.memberId),
        eq(schema.sites.status, "active"),
        eq(schema.sites.kind, "chair"),
      ),
    );
  const on = new Map<string, { domains: boolean; names: boolean }>();
  for (const siteId of new Set(rows.map((row) => row.address.siteId))) {
    const features = await getSiteFeatures(siteId);
    const pages = features.isOn("chair_page");
    on.set(siteId, { domains: pages && features.isOn("domain_pages"), names: pages && (features.isOn("domain_pages") || features.isOn("site_names")) });
  }
  const found: OwnPageAddress[] = [];
  for (const id of new Set(rows.map((row) => row.address.id))) {
    const mine = rows.filter((row) => row.address.id === id);
    const { address, slug } = mine[0];
    // The starter address and a name are the platform's own; a domain is the chair's.
    const ours = address.position === 0 ? starterAddress(slug) : address.label ? nameAddress(address.label) : null;
    if (!(ours ? on.get(address.siteId)?.names : on.get(address.siteId)?.domains)) continue;
    const hostnames = ours ? [stripPort(ours)] : mine.flatMap((row) => (row.hostname && row.status === "active" ? [row.hostname] : [])).sort((a, b) => a.length - b.length);
    if (hostnames.length === 0) continue;
    found.push({ siteId: address.siteId, siteSlug: slug, memberId: address.memberId!, address: ours ?? hostnames[0], hostnames });
  }
  return found;
}

/** What an address shows, when it shows one chair's own page. Null for every other address. */
export async function ownPageAt(host: string): Promise<OwnPageAddress | null> {
  const bare = stripPort(host);
  return (await all()).find((page) => page.hostnames.includes(bare)) ?? null;
}

/** The address a chair's page has to itself. Null when it lives at /chair/<name> on the site. */
export async function ownPageOf(siteId: string, memberId: string): Promise<OwnPageAddress | null> {
  return (await all()).find((page) => page.siteId === siteId && page.memberId === memberId) ?? null;
}

/** What such an address answers itself. Its other pages are the site's, at the site's main address. */
const KEPT = new Set(["/", "/interview", "/sitemap.xml", "/robots.txt", "/admin"]);

/**
 * Where a visitor of such an address is sent for a page that is the
 * site's: its main address, by host. Null when they should stay.
 */
export async function siteAddressFor(host: string, pathname: string): Promise<string | null> {
  if (KEPT.has(pathname)) return null;
  const page = await ownPageAt(host);
  if (!page) return null;
  const main = await primaryAddress({ id: page.siteId, slug: page.siteSlug });
  if (page.hostnames.includes(stripPort(main))) return null;
  // On a developer machine the sites answer on the port the page was asked on.
  const port = /:/.test(main) ? "" : host.slice(stripPort(host).length);
  return `${main}${port}`;
}
