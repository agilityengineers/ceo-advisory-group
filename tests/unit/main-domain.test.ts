import { asc, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { ensureFirstSite, ensureMainSite, ensureReferenceData } from "@/server/bootstrap";
import { platformDb, schema } from "@/server/db/client";
import { checkSiteDomain, loadSiteDomain, removeSiteDomain } from "@/server/domains";
import { mainSiteSlug, moveMainDomain, planMainDomainMove } from "@/server/main-domain";
import { addSiteDomain, makeMainDomain } from "@/server/more-domains";
import { fakeAddDns, fakeWorld, resetFakeWorld } from "@/server/services/fake-world";
import { findSiteByHost, forgetSiteCache, primaryAddress } from "@/server/tenancy/sites";
import { makeSite, makeUser, resetDatabase, switchOn } from "./helpers";

/** Go-live day, the last step: the main domain shows the owner's chair site, and can be put back. */

const ROOT = "platform.test";
const WWW = `www.${ROOT}`;
let first: Awaited<ReturnType<typeof ensureFirstSite>>;
let main: Awaited<ReturnType<typeof ensureMainSite>>;

beforeEach(async () => {
  await resetDatabase();
  await ensureReferenceData();
  resetFakeWorld();
  forgetSiteCache();
  first = await ensureFirstSite({ slug: "clarence-williams", name: "Clarence's site" });
  main = await ensureMainSite({ name: "CEO Advisory Group" });
});

const everything = async () => ({
  sites: await platformDb().select().from(schema.sites).orderBy(asc(schema.sites.slug)),
  addresses: (await platformDb().select().from(schema.siteAddresses)).map((a) => [a.siteId, a.position, a.baseDomain, a.isMain, a.shows].join()).sort(),
  domains: (await platformDb().select().from(schema.siteDomains)).map((d) => [d.siteId, d.hostname, d.isPrimary, d.status].join()).sort(),
});
const shows = async (host: string) => (await findSiteByHost(host))?.slug ?? null;
const mainAddresses = async (siteId: string) => (await platformDb().select().from(schema.siteAddresses).where(eq(schema.siteAddresses.siteId, siteId))).filter((a) => a.isMain).map((a) => a.baseDomain);

describe("moving the main domain", () => {
  it("says what would happen, and changes nothing", async () => {
    const before = await everything();
    expect(await planMainDomainMove("clarence-williams")).toEqual({
      domain: ROOT,
      from: { slug: "main", name: "CEO Advisory Group", addressAfter: `main.${ROOT}` },
      to: { slug: "clarence-williams", name: "Clarence's site", addressBefore: `clarence-williams.${ROOT}` },
      problems: [],
      alreadyThere: false,
    });
    expect(await everything()).toEqual(before);
  });

  it("shows the chair's site on both forms, keeps both starter addresses, and names one real address", async () => {
    // Somebody visited a moment ago, so the old answer is remembered.
    expect(await shows(ROOT)).toBe("main");
    await moveMainDomain("clarence-williams");
    for (const host of [ROOT, WWW, `clarence-williams.${ROOT}`]) expect(await shows(host), host).toBe("clarence-williams");
    expect(await shows(`main.${ROOT}`)).toBe("main");
    expect(await primaryAddress(first)).toBe(ROOT);
    expect(await primaryAddress(main)).toBe(`main.${ROOT}`);
    expect(await mainAddresses(first.id)).toEqual([ROOT]);
    expect(await mainAddresses(main.id)).toEqual([null]);
    expect(await loadSiteDomain(first)).toMatchObject({ domain: ROOT, managedByPlatform: true, switched: true });
    expect((await platformDb().select().from(schema.auditLog)).map((line) => line.action).filter((action) => action.startsWith("main_domain")).sort()).toEqual(["main_domain.arrived", "main_domain.left"]);
    // Nothing is asked of Cloudflare: the main domain is the platform's own.
    expect(fakeWorld().calls).toEqual([]);
  });

  it("stays moved through the next publish, and a second run does nothing", async () => {
    await moveMainDomain("clarence-williams");
    const after = await everything();
    await ensureFirstSite({ slug: "clarence-williams", name: "Clarence's site" });
    await ensureMainSite({ name: "CEO Advisory Group" });
    expect((await moveMainDomain("clarence-williams")).alreadyThere).toBe(true);
    expect(await everything()).toEqual(after);
  });

  it("can be put back exactly as it was", async () => {
    const before = await everything();
    await moveMainDomain("clarence-williams");
    await moveMainDomain(await mainSiteSlug());
    expect(await everything()).toEqual(before);
    expect(await shows(ROOT)).toBe("main");
  });

  it("joins the domains a chair already has, and hands back to them when it leaves", async () => {
    const actor = (await makeUser()).id;
    await switchOn(first.id, "more_domains");
    const dns = (base: string) => [base, `www.${base}`].forEach((name) => fakeAddDns({ type: "CNAME", name, content: "customers.platform.test" }));
    dns("own.test");
    await checkSiteDomain({ site: first, domain: "own.test", actorUserId: actor });
    await moveMainDomain("clarence-williams");
    expect(await primaryAddress(first)).toBe(ROOT);
    expect(await shows("own.test")).toBe("clarence-williams");
    // The chair may still add one, and choose another main one; the main domain itself is not theirs to remove.
    dns("third.test");
    await addSiteDomain({ site: first, domain: "third.test", actorUserId: actor });
    expect(await primaryAddress(first)).toBe(ROOT);
    const idOf = async (name: string) => (await platformDb().select().from(schema.siteAddresses)).find((a) => a.baseDomain === name)!.id;
    await expect(removeSiteDomain({ site: first, actorUserId: actor, addressId: await idOf(ROOT) })).rejects.toThrow("cannot be changed here");
    await makeMainDomain({ site: first, addressId: await idOf("third.test"), actorUserId: actor });
    expect(await primaryAddress(first)).toBe("third.test");
    await makeMainDomain({ site: first, addressId: await idOf(ROOT), actorUserId: actor });
    await moveMainDomain("main");
    expect(await primaryAddress(first)).toBe("own.test");
    expect(await mainAddresses(first.id)).toEqual(["own.test"]);
  });

  it("is refused for a site that is not ready, and then nothing has changed", async () => {
    const other = await makeSite("beta");
    const before = await everything();
    await expect(moveMainDomain("beta")).rejects.toThrow("has not published its front page");
    await expect(moveMainDomain("nobody")).rejects.toThrow('No site is named "nobody".');
    await platformDb().update(schema.sites).set({ status: "suspended" }).where(eq(schema.sites.id, other.id));
    expect((await planMainDomainMove("beta")).problems).toHaveLength(2);
    await platformDb().update(schema.sites).set({ status: "active" }).where(eq(schema.sites.id, other.id));
    for (const position of [1, 2, 3]) await platformDb().insert(schema.siteAddresses).values({ siteId: first.id, position, baseDomain: `d${position}.test` });
    await expect(moveMainDomain("clarence-williams")).rejects.toThrow("has 3 domains already");
    await platformDb().delete(schema.siteAddresses).where(eq(schema.siteAddresses.siteId, first.id));
    expect((await everything()).domains).toEqual(before.domains);
  });

  it("is refused when the two forms show different sites", async () => {
    await platformDb().update(schema.siteDomains).set({ siteId: first.id, siteAddressId: null }).where(eq(schema.siteDomains.hostname, WWW));
    await expect(moveMainDomain("clarence-williams")).rejects.toThrow("do not both show one site");
    expect(await shows(ROOT)).toBe("main");
  });
});
