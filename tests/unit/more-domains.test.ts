import type { NextFetchEvent } from "next/server";
import { NextRequest } from "next/server";
import { asc, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { ensureReferenceData } from "@/server/bootstrap";
import { platformDb, schema } from "@/server/db/client";
import { checkSiteDomain, loadSiteDomain, refreshSiteDomain, removeSiteDomain } from "@/server/domains";
import { getSiteFeatures } from "@/server/features";
import { addSiteDomain, hasSeveralDomains, loadMoreDomains, makeMainDomain, setAddressShows } from "@/server/more-domains";
import { fakeAddDns, fakeWorld, resetFakeWorld } from "@/server/services/fake-world";
import { ownPageAt, ownPageOf } from "@/server/tenancy/own-pages";
import { findSiteByHost, forgetSiteCache, primaryAddress } from "@/server/tenancy/sites";
import proxy from "@/proxy";
import { makeMember, makeSite, resetDatabase, switchOn } from "./helpers";

/** A second and third domain on a chair's site, and a domain that shows one chair's own page. */

const TARGET = "customers.platform.test";
let site: Awaited<ReturnType<typeof makeSite>>;
let actor: string;
let chair: string;

beforeEach(async () => {
  await resetDatabase();
  await ensureReferenceData();
  resetFakeWorld();
  forgetSiteCache();
  site = await makeSite("alpha");
  const { user, member } = await makeMember(site.id, "chair");
  actor = user.id;
  chair = member.id;
});

const addresses = () =>
  platformDb()
    .select({ position: schema.siteAddresses.position, name: schema.siteAddresses.baseDomain, main: schema.siteAddresses.isMain, shows: schema.siteAddresses.shows })
    .from(schema.siteAddresses)
    .where(eq(schema.siteAddresses.siteId, site.id))
    .orderBy(asc(schema.siteAddresses.position));
const idOf = async (name: string | null) => (await platformDb().select().from(schema.siteAddresses).where(eq(schema.siteAddresses.siteId, site.id))).find((a) => a.baseDomain === name)!.id;
const mainOnes = async () => (await addresses()).filter((a) => a.main).map((a) => a.name);
const dns = (base: string) => ["", "www."].forEach((form) => fakeAddDns({ type: "CNAME", name: `${form}${base}`, content: TARGET }));
const card = async () => loadMoreDomains(site, await getSiteFeatures(site.id));

/** The first domain, connected, the way the Domain card does it. */
async function first(base = "first.test") {
  dns(base);
  await checkSiteDomain({ site, domain: base, actorUserId: actor });
}
/** Another one beside it, connected. */
async function another(base: string) {
  dns(base);
  await addSiteDomain({ site, domain: base, actorUserId: actor });
}
async function page(memberId: string, slug: string, first = "Jane") {
  await platformDb().insert(schema.chairProfiles).values({ siteId: site.id, memberId, firstName: first, lastName: "Doe" });
  await platformDb().insert(schema.chairPages).values({ siteId: site.id, memberId, mode: "own", slug });
}
async function visit(host: string, path: string, method = "GET") {
  const response = (await proxy(new NextRequest(`http://${host}${path}`, { method, headers: { host } }), {} as NextFetchEvent))!;
  return { status: response.status, location: response.headers.get("location"), rewrite: response.headers.get("x-middleware-rewrite") };
}

describe("more than one domain", () => {
  it("is refused, and has no card, until the super admin switches it on", async () => {
    await first();
    expect(await card()).toBeNull();
    await expect(addSiteDomain({ site, domain: "second.test", actorUserId: actor })).rejects.toThrow("not switched on");
    await expect(makeMainDomain({ site, addressId: await idOf("first.test"), actorUserId: actor })).rejects.toThrow("not switched on");
    await expect(setAddressShows({ site, addressId: await idOf(null), memberId: chair, actorUserId: actor })).rejects.toThrow("not switched on");
    expect(await addresses()).toHaveLength(2);
  });

  it("adds a second and third beside the first, and never a fourth", async () => {
    await switchOn(site.id, "more_domains");
    await first();
    await another("second.test");
    await addSiteDomain({ site, domain: "https://www.third.test/", actorUserId: actor });
    expect(await addresses()).toMatchObject([{ position: 0, main: false }, { name: "first.test", main: true }, { name: "second.test", main: false }, { name: "third.test", main: false }]);
    await expect(addSiteDomain({ site, domain: "fourth.test", actorUserId: actor })).rejects.toThrow("has three domains");
    // Every connected one shows the site. The one still waiting does not.
    for (const host of ["first.test", "www.first.test", "second.test", "www.second.test", "alpha.platform.test"]) expect((await findSiteByHost(host))?.id, host).toBe(site.id);
    expect(await findSiteByHost("third.test")).toBeNull();
    expect(await primaryAddress(site)).toBe("first.test");
    expect(await card()).toMatchObject({ mayAdd: false, mayChooseMain: true, chairs: null, addresses: [{ first: true, connected: true }, { connected: true }, { connected: false, records: [{ name: "www" }, { name: "@" }] }, { starter: true }] });
    // Each is announced once, as it connects.
    const told = fakeWorld().sent.filter((email) => /is now live/.test(email.subject)).map((email) => email.subject);
    expect(told).toEqual(["Your domain first.test is now live", "Your domain second.test is now live"]);
    dns("third.test");
    await platformDb().update(schema.siteDomains).set({ lastCheckedAt: null });
    await refreshSiteDomain(site);
    expect((await findSiteByHost("third.test"))?.id).toBe(site.id);
    expect(await mainOnes()).toEqual(["first.test"]);
  });

  it("two people adding a domain at once never make a fourth", async () => {
    await switchOn(site.id, "more_domains");
    await first();
    const tries = await Promise.allSettled(["a.test", "b.test", "c.test", "d.test"].map((domain) => addSiteDomain({ site, domain, actorUserId: actor })));
    expect(tries.filter((one) => one.status === "fulfilled")).toHaveLength(2);
    expect((await addresses()).map((a) => a.position)).toEqual([0, 1, 2, 3]);
  });

  it("refuses one the site has, and one another site has", async () => {
    await switchOn(site.id, "more_domains");
    await first();
    await another("second.test");
    await expect(addSiteDomain({ site, domain: "www.first.test", actorUserId: actor })).rejects.toThrow("already one of your domains");
    // Nor may the Domain card turn the first into the second.
    await expect(checkSiteDomain({ site, domain: "second.test", actorUserId: actor })).rejects.toThrow("already one of your domains");
    const other = await makeSite("beta");
    await checkSiteDomain({ site: other, domain: "taken.test", actorUserId: actor });
    await expect(addSiteDomain({ site, domain: "taken.test", actorUserId: actor })).rejects.toThrow("Another site already uses that domain.");
    await expect(checkSiteDomain({ site, domain: "x.test", actorUserId: actor, addressId: (await platformDb().select().from(schema.siteAddresses)).find((a) => a.siteId === other.id)!.id })).rejects.toThrow("no longer on your site");
    expect((await addresses()).map((a) => a.name)).toEqual([null, "first.test", "second.test"]);
  });

  it("the chair chooses the main one, and only a connected one", async () => {
    await switchOn(site.id, "more_domains");
    await first();
    await another("second.test");
    await addSiteDomain({ site, domain: "third.test", actorUserId: actor });
    await expect(makeMainDomain({ site, addressId: await idOf("third.test"), actorUserId: actor })).rejects.toThrow("not connected yet");
    await makeMainDomain({ site, addressId: await idOf("second.test"), actorUserId: actor });
    expect(await mainOnes()).toEqual(["second.test"]);
    expect(await primaryAddress(site)).toBe("second.test");
    // Looking at the first again does not take it back.
    await checkSiteDomain({ site, domain: "first.test", actorUserId: actor });
    expect(await primaryAddress(site)).toBe("second.test");
    expect(await loadSiteDomain(site)).toMatchObject({ domain: "first.test", switched: false, mainAddress: "second.test", otherDomains: ["second.test", "third.test"] });
  });

  it("one goes and the rest stay; the next connected one takes over as main", async () => {
    await switchOn(site.id, "more_domains");
    await first();
    await another("second.test");
    await another("third.test");
    await removeSiteDomain({ site, actorUserId: actor, addressId: await idOf("third.test") });
    expect(await mainOnes()).toEqual(["first.test"]);
    await removeSiteDomain({ site, actorUserId: actor });
    expect(await addresses()).toMatchObject([{ position: 0, main: false }, { position: 2, name: "second.test", main: true }]);
    expect(await primaryAddress(site)).toBe("second.test");
    expect(await findSiteByHost("first.test")).toBeNull();
    // Its place is free again.
    await another("fourth.test");
    expect((await addresses()).map((a) => [a.position, a.name])).toEqual([[0, null], [1, "fourth.test"], [2, "second.test"]]);
    for (const name of ["second.test", "fourth.test"]) await removeSiteDomain({ site, actorUserId: actor, addressId: await idOf(name) });
    expect(await addresses()).toMatchObject([{ position: 0, main: true }]);
    expect(await primaryAddress(site)).toBe("alpha.platform.test");
  });

  it("switched off again, a domain keeps working and can only be removed", async () => {
    await switchOn(site.id, "more_domains");
    await first();
    await another("second.test");
    await switchOn(site.id, "more_domains", false);
    expect((await findSiteByHost("second.test"))?.id).toBe(site.id);
    expect(await card()).toMatchObject({ mayAdd: false, mayChooseMain: false, addresses: [{ name: "first.test" }, { name: "second.test" }, { starter: true }] });
    await removeSiteDomain({ site, actorUserId: actor, addressId: await idOf("second.test") });
    expect(await card()).toBeNull();
  });

  it("the board says which address only when there is more than one domain", async () => {
    await switchOn(site.id, "more_domains");
    await first();
    expect(await hasSeveralDomains(site.id)).toBe(false);
    await another("second.test");
    expect(await hasSeveralDomains(site.id)).toBe(true);
  });
});

describe("a domain that shows one chair's own page", () => {
  beforeEach(async () => {
    await switchOn(site.id, "more_domains");
    await switchOn(site.id, "domain_pages");
    await first();
    await another("jane.test");
    await page(chair, "jane-doe");
  });
  const show = async (name: string | null, memberId: string | null) => setAddressShows({ site, addressId: await idOf(name), memberId, actorUserId: actor });

  it("answers with that page, and sends every other page to the main address", async () => {
    expect(await card()).toMatchObject({ chairs: [{ memberId: chair, name: "Jane Doe" }] });
    await show("jane.test", chair);
    expect(await ownPageAt("www.jane.test")).toMatchObject({ address: "jane.test", memberId: chair, siteId: site.id });
    expect(await ownPageOf(site.id, chair)).toMatchObject({ address: "jane.test" });
    for (const path of ["/", "/interview?from=chair", "/sitemap.xml", "/robots.txt", "/admin"]) expect(await visit("jane.test", path), path).toMatchObject({ location: null, rewrite: expect.stringContaining("/sites/jane.test") });
    expect(await visit("www.jane.test", "/meetings/ce-march-2027?a=1")).toMatchObject({ status: 307, location: "http://first.test/meetings/ce-march-2027?a=1" });
    expect(await visit("jane.test", "/chair/jane-doe")).toMatchObject({ status: 307, location: "http://first.test/chair/jane-doe" });
    // Files and the app's own endpoints, a form being sent, and every other address stay.
    expect((await visit("jane.test", "/files/x")).location).toBeNull();
    expect((await visit("jane.test", "/contact", "POST")).location).toBeNull();
    expect((await visit("first.test", "/contact")).location).toBeNull();
    expect((await visit("alpha.platform.test", "/contact")).location).toBeNull();
  });

  it("the starter address may show one too, while a domain is the main one", async () => {
    await show(null, chair);
    expect(await ownPageAt("alpha.platform.test")).toMatchObject({ address: "alpha.platform.test" });
    expect((await visit("alpha.platform.test", "/contact")).location).toBe("http://first.test/contact");
    // The last domains go: the starter address is the main one, and the whole site again.
    for (const name of ["jane.test", "first.test"]) await removeSiteDomain({ site, actorUserId: actor, addressId: await idOf(name) });
    expect(await addresses()).toEqual([{ position: 0, name: null, main: true, shows: "site" }]);
    expect(await ownPageAt("alpha.platform.test")).toBeNull();
    expect((await visit("alpha.platform.test", "/contact")).location).toBeNull();
  });

  it("the main address always shows the whole site", async () => {
    await expect(show("first.test", chair)).rejects.toThrow("The main address shows the whole site");
    await show("jane.test", chair);
    await expect(makeMainDomain({ site, addressId: await idOf("jane.test"), actorUserId: actor })).rejects.toThrow("shows the whole site");
    // Nor does it become the main one by itself when the main one goes.
    await removeSiteDomain({ site, actorUserId: actor });
    expect(await mainOnes()).toEqual([null]);
    expect(await ownPageAt("jane.test")).not.toBeNull();
    // It does once it shows the whole site again.
    await show("jane.test", null);
    expect(await mainOnes()).toEqual(["jane.test"]);
    // The database holds to it as well.
    await expect(platformDb().update(schema.siteAddresses).set({ shows: "chair_page" }).where(eq(schema.siteAddresses.isMain, true))).rejects.toThrow();
  });

  it("one page has one address, and only a chair of the site with a page has one", async () => {
    await another("third.test");
    await show("jane.test", chair);
    await expect(show("third.test", chair)).rejects.toThrow("already on jane.test");
    const { member: co } = await makeMember(site.id, "co_chair");
    await expect(show("third.test", co.id)).rejects.toThrow("no page of their own");
    const { member: helper } = await makeMember(site.id, "assistant");
    await page(helper.id, "helper", "Hal");
    await expect(show("third.test", helper.id)).rejects.toThrow("no page of their own");
    const other = await makeSite("beta");
    const { member: stranger } = await makeMember(other.id, "chair");
    await expect(show("third.test", stranger.id)).rejects.toThrow("no page of their own");
  });

  it("off, or with chair pages off, every address shows the whole site again", async () => {
    await show("jane.test", chair);
    for (const key of ["domain_pages", "chair_page"]) {
      await switchOn(site.id, key, false);
      forgetSiteCache();
      expect(await ownPageAt("jane.test"), key).toBeNull();
      expect((await visit("jane.test", "/contact")).location, key).toBeNull();
      await switchOn(site.id, key);
      forgetSiteCache();
    }
    await switchOn(site.id, "domain_pages", false);
    await show("jane.test", null);
    expect(await ownPageAt("jane.test")).toBeNull();
  });
});
