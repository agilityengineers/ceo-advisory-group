import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { recordAudit } from "@/server/audit";
import { platformDb, schema, type SiteTx } from "@/server/db/client";
import { env } from "@/server/env";
import { MOST_DOMAINS, setMainAddress } from "@/server/domains";
import { stripPort } from "@/server/tenancy/host";
import { findMainSite, findSiteBySlug, forgetSiteCache, starterAddress, type SiteRecord } from "@/server/tenancy/sites";

/**
 * Which site the platform's main domain shows. It starts with the
 * platform's own site; on go-live day the owner moves it to their own
 * chair site, with `npm run main-domain:move`, and can move it back the
 * same way.
 *
 * Only the domain and its www form change hands. Both sites keep
 * everything else, and each keeps its starter address, so nothing that
 * was shared stops working. PLATFORM_ROOT_DOMAIN stays as it is: starter
 * addresses are made from it.
 */

export type MainDomainMove = {
  domain: string;
  from: { slug: string; name: string; addressAfter: string } | null;
  to: { slug: string; name: string; addressBefore: string };
  /** What stands in the way, in words for the person running it. Empty when the move can go ahead. */
  problems: string[];
  /** True when the domain already shows that site. */
  alreadyThere: boolean;
};

export class MainDomainError extends Error {}

const rootDomain = () => stripPort(env().PLATFORM_ROOT_DOMAIN.toLowerCase());
type Tx = Parameters<Parameters<ReturnType<typeof platformDb>["transaction"]>[0]>[0];
type Reader = ReturnType<typeof platformDb> | Tx;

/** Everything the plan and the move both need, read once. */
async function look(db: Reader, slug: string) {
  const root = rootDomain();
  const target = await findSiteBySlug(slug);
  if (!target) throw new MainDomainError(`No site is named "${slug}".`);
  const rows = await db.select().from(schema.siteDomains).where(inArray(schema.siteDomains.hostname, [root, `www.${root}`]));
  const holders = [...new Set(rows.map((row) => row.siteId))];
  const holder = holders.length > 0 ? ((await db.select().from(schema.sites).where(eq(schema.sites.id, holders[0])).limit(1))[0] ?? null) : null;
  const addresses = await db.select().from(schema.siteAddresses).where(eq(schema.siteAddresses.siteId, target.id));
  const [page] = await db.select({ publishedAt: schema.siteFrontPages.publishedAt }).from(schema.siteFrontPages).where(eq(schema.siteFrontPages.siteId, target.id));
  const places = Array.from({ length: MOST_DOMAINS }, (_, index) => index + 1).filter((place) => !addresses.some((address) => address.position === place));
  const [primary] = await db
    .select({ hostname: schema.siteDomains.hostname })
    .from(schema.siteDomains)
    .where(and(eq(schema.siteDomains.siteId, target.id), eq(schema.siteDomains.isPrimary, true), eq(schema.siteDomains.status, "active")));

  const alreadyThere = rows.length === 2 && holders.length === 1 && holders[0] === target.id;
  const problems: string[] = [];
  if (!alreadyThere) {
    if (rows.length !== 2 || holders.length > 1) problems.push(`${root} and www.${root} do not both show one site. Look at them by hand first.`);
    if (rows.some((row) => row.cloudflareHostnameId)) problems.push(`${root} is set up as a chair's own domain at Cloudflare. Look at it by hand first.`);
    if (target.status !== "active") problems.push(`${target.name} is suspended.`);
    if (!page?.publishedAt) problems.push(`${target.name} has not published its front page.`);
    if (places.length === 0) problems.push(`${target.name} has ${MOST_DOMAINS} domains already. Remove one first.`);
  }
  return { root, target, holder, rows, place: places[0], before: primary?.hostname ?? starterAddress(target.slug), problems, alreadyThere };
}

/** What a move would do. Changes nothing. */
export async function planMainDomainMove(slug: string): Promise<MainDomainMove> {
  const { root, target, holder, before, problems, alreadyThere } = await look(platformDb(), slug);
  return {
    domain: root,
    from: holder ? { slug: holder.slug, name: holder.name, addressAfter: await addressWithout(holder, root) } : null,
    to: { slug: target.slug, name: target.name, addressBefore: before },
    problems,
    alreadyThere,
  };
}

/** Where a site is found once the main domain has left it: its next connected domain that shows the whole site, or its starter address. */
async function addressWithout(site: SiteRecord, root: string): Promise<string> {
  return (await nextAddress(platformDb(), site.id, root))?.hostname ?? starterAddress(site.slug);
}

async function nextAddress(db: Reader, siteId: string, root: string) {
  const rows = await db
    .select({ id: schema.siteDomains.id, hostname: schema.siteDomains.hostname, status: schema.siteDomains.status, base: schema.siteAddresses.baseDomain, addressId: schema.siteAddresses.id, position: schema.siteAddresses.position })
    .from(schema.siteDomains)
    .innerJoin(schema.siteAddresses, eq(schema.siteAddresses.id, schema.siteDomains.siteAddressId))
    .where(and(eq(schema.siteDomains.siteId, siteId), eq(schema.siteAddresses.shows, "site")));
  return rows
    .filter((row) => row.base !== root && row.hostname === row.base && rows.filter((other) => other.addressId === row.addressId).every((other) => other.status === "active"))
    .sort((a, b) => a.position - b.position)[0];
}

/** Moves the main domain and its www form to a site, as its main address. All of it, or none. */
export async function moveMainDomain(slug: string): Promise<MainDomainMove> {
  const plan = await planMainDomainMove(slug);
  if (plan.alreadyThere) return plan;
  if (plan.problems.length > 0) throw new MainDomainError(plan.problems.join(" "));

  await platformDb().transaction(async (tx) => {
    // Read again inside the change, with both hostnames held, so two moves cannot cross.
    await tx.select({ id: schema.siteDomains.id }).from(schema.siteDomains).where(inArray(schema.siteDomains.hostname, [plan.domain, `www.${plan.domain}`])).for("update");
    const { root, target, holder, rows, place, problems } = await look(tx, slug);
    if (problems.length > 0 || !holder) throw new MainDomainError(problems.join(" ") || "The main domain shows no site.");

    // The site that arrives: a place for the domain, which becomes its main address.
    const [address] = await tx.insert(schema.siteAddresses).values({ siteId: target.id, position: place, baseDomain: root }).returning({ id: schema.siteAddresses.id });
    await tx.update(schema.siteDomains).set({ isPrimary: false }).where(and(eq(schema.siteDomains.siteId, target.id), eq(schema.siteDomains.isPrimary, true)));
    const left = rows.flatMap((row) => (row.siteAddressId ? [row.siteAddressId] : []));
    for (const row of rows) {
      await tx
        .update(schema.siteDomains)
        .set({ siteId: target.id, siteAddressId: address.id, isPrimary: row.hostname === root })
        .where(eq(schema.siteDomains.id, row.id));
    }
    await setMainAddress(tx as unknown as SiteTx, target.id, address.id);

    // The site it leaves: its next domain, or its starter address, is the main one.
    const next = await nextAddress(tx, holder.id, root);
    await setMainAddress(tx as unknown as SiteTx, holder.id, next?.addressId ?? null);
    if (next) await tx.update(schema.siteDomains).set({ isPrimary: true }).where(eq(schema.siteDomains.id, next.id));
    if (left.length > 0) await tx.delete(schema.siteAddresses).where(inArray(schema.siteAddresses.id, left));

    for (const [siteId, action] of [
      [holder.id, "main_domain.left"],
      [target.id, "main_domain.arrived"],
    ] as const) {
      await recordAudit({ siteId, action, targetType: "domain", targetId: root, metadata: { from: holder.slug, to: target.slug } }, tx as unknown as SiteTx);
    }
  });
  forgetSiteCache();
  return plan;
}

/** The slug of the platform's own site, for moving the domain back. */
export async function mainSiteSlug(): Promise<string> {
  const site = await findMainSite();
  if (!site) throw new MainDomainError("The platform has no main site yet.");
  return site.slug;
}
