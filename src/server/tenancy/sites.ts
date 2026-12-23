import "server-only";
import { and, asc, eq, isNotNull } from "drizzle-orm";
import { platformDb, schema } from "@/server/db/client";
import { env } from "@/server/env";
import { starterSlugFromHost, stripPort } from "./host";

export type SiteRecord = typeof schema.sites.$inferSelect;

type CacheEntry = { site: SiteRecord | null; at: number };
const cache = new Map<string, CacheEntry>();
const TTL_MS = 30_000;

/**
 * Finds the chair site an address belongs to.
 *
 * A starter address is `<slug>.<root domain>`. Anything else must be a
 * domain a chair has connected and that has gone active. Suspended sites
 * and unknown addresses give null, which the caller turns into "not found".
 */
export async function findSiteByHost(host: string): Promise<SiteRecord | null> {
  const bare = stripPort(host);
  if (!bare) return null;
  const hit = cache.get(bare);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.site;

  const db = platformDb();
  let site: SiteRecord | null = null;

  const slug = starterSlugFromHost(bare, env().PLATFORM_ROOT_DOMAIN);
  if (slug) {
    const rows = await db.select().from(schema.sites).where(eq(schema.sites.slug, slug)).limit(1);
    site = rows[0] ?? null;
    // Or one of the names a site holds under the root domain, such as a city's or a chair's.
    if (!site) {
      const named = await db
        .select({ site: schema.sites })
        .from(schema.siteAddresses)
        .innerJoin(schema.sites, eq(schema.sites.id, schema.siteAddresses.siteId))
        .where(eq(schema.siteAddresses.label, slug))
        .limit(1);
      site = named[0]?.site ?? null;
    }
  }
  if (!site) {
    const rows = await db
      .select({ site: schema.sites })
      .from(schema.siteDomains)
      .innerJoin(schema.sites, eq(schema.sites.id, schema.siteDomains.siteId))
      .where(and(eq(schema.siteDomains.hostname, bare), eq(schema.siteDomains.status, "active")))
      .limit(1);
    site = rows[0]?.site ?? null;
  }
  if (site && site.status !== "active") site = null;

  cache.set(bare, { site, at: Date.now() });
  return site;
}

/**
 * The platform's own site, on the main domain: it names no chair, and what
 * people ask for there waits for the super admin to choose one. Null until
 * the first publish has made it.
 */
export async function findMainSite(): Promise<SiteRecord | null> {
  const rows = await platformDb().select().from(schema.sites).where(eq(schema.sites.kind, "main")).limit(1);
  return rows[0] ?? null;
}

/**
 * The first chair site: the one the main domain showed before the
 * platform had a site of its own. Links shared in those days pointed at
 * the main domain, so its pages are still looked for there.
 */
export async function findFirstChairSite(): Promise<SiteRecord | null> {
  const rows = await platformDb()
    .select()
    .from(schema.sites)
    .where(and(eq(schema.sites.kind, "chair"), eq(schema.sites.status, "active")))
    .orderBy(asc(schema.sites.createdAt))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * The home site: the chair site whose board takes the requests that
 * belong to no chair, and a copy of each request sent from a free chair's
 * page. Null until the super admin names one.
 */
export async function findHomeSite(): Promise<SiteRecord | null> {
  const rows = await platformDb()
    .select()
    .from(schema.sites)
    .where(and(eq(schema.sites.isHome, true), eq(schema.sites.kind, "chair"), eq(schema.sites.status, "active")))
    .limit(1);
  return rows[0] ?? null;
}

/** True for the platform's own site. Every other site is one chair's. */
export function isMainSite(site: Pick<SiteRecord, "kind">): boolean {
  return site.kind === "main";
}

export async function findSiteById(id: string): Promise<SiteRecord | null> {
  const rows = await platformDb().select().from(schema.sites).where(eq(schema.sites.id, id)).limit(1);
  return rows[0] && rows[0].status === "active" ? rows[0] : null;
}

export async function findSiteBySlug(slug: string): Promise<SiteRecord | null> {
  const rows = await platformDb()
    .select()
    .from(schema.sites)
    .where(eq(schema.sites.slug, slug))
    .limit(1);
  return rows[0] ?? null;
}

/** The address a site answers on first: its own active domain, else the name it chose as its main one, else the starter address. */
export async function primaryAddress(site: Pick<SiteRecord, "id" | "slug">): Promise<string> {
  const rows = await platformDb()
    .select({ hostname: schema.siteDomains.hostname })
    .from(schema.siteDomains)
    .where(
      and(
        eq(schema.siteDomains.siteId, site.id),
        eq(schema.siteDomains.status, "active"),
        eq(schema.siteDomains.isPrimary, true),
      ),
    )
    .limit(1);
  if (rows[0]) return rows[0].hostname;
  const named = await platformDb()
    .select({ label: schema.siteAddresses.label })
    .from(schema.siteAddresses)
    .where(and(eq(schema.siteAddresses.siteId, site.id), eq(schema.siteAddresses.isMain, true), isNotNull(schema.siteAddresses.label)))
    .limit(1);
  return named[0]?.label ? nameAddress(named[0].label) : starterAddress(site.slug);
}

/** A name under the root domain, as an address: "alpharetta" is `alpharetta.<root domain>`. */
export function nameAddress(label: string): string {
  return `${label}.${env().PLATFORM_ROOT_DOMAIN}`;
}

export function starterAddress(slug: string): string {
  return `${slug}.${env().PLATFORM_ROOT_DOMAIN}`;
}

/** Call after a domain or site changes so the next request sees it. */
export function forgetSiteCache() {
  cache.clear();
  // Which addresses show a chair's own page (own-pages.ts): shared with the request proxy.
  (globalThis as unknown as { cagOwnPages?: unknown }).cagOwnPages = undefined;
}
