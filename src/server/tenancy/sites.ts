import "server-only";
import { and, eq } from "drizzle-orm";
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

export async function findSiteBySlug(slug: string): Promise<SiteRecord | null> {
  const rows = await platformDb()
    .select()
    .from(schema.sites)
    .where(eq(schema.sites.slug, slug))
    .limit(1);
  return rows[0] ?? null;
}

/** The address a site answers on first: its own active domain, else the starter address. */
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
  return rows[0]?.hostname ?? starterAddress(site.slug);
}

export function starterAddress(slug: string): string {
  return `${slug}.${env().PLATFORM_ROOT_DOMAIN}`;
}

/** Call after a domain or site changes so the next request sees it. */
export function forgetSiteCache() {
  cache.clear();
}
