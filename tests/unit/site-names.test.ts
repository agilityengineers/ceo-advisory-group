import type { NextFetchEvent } from "next/server";
import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { setAccountLevel } from "@/server/account-levels";
import { ensureMainSite, ensureReferenceData } from "@/server/bootstrap";
import { createChairSite, slugIsFree } from "@/server/chair-sites";
import { platformDb, schema } from "@/server/db/client";
import { checkSiteDomain, loadSiteDomain } from "@/server/domains";
import { getSiteFeatures } from "@/server/features";
import { forgetFreePages } from "@/server/free-pages";
import { addSiteName, listHeldNames, loadMoreDomains, makeMainDomain, moveSiteName, removeSiteName, setAddressShows } from "@/server/more-domains";
import { fakeAddDns, resetFakeWorld } from "@/server/services/fake-world";
import { ownPageAt } from "@/server/tenancy/own-pages";
import { findSiteByHost, forgetSiteCache, primaryAddress } from "@/server/tenancy/sites";
import proxy from "@/proxy";
import { makeMember, makeSite, makeUser, resetDatabase, switchOn } from "./helpers";

/** Names under the main domain: a group's or a city's, and one for each chair's own page. */

let site: Awaited<ReturnType<typeof makeSite>>;
let actor: string;
let chair: string;
let coChair: string;
const owner = { isSuperAdmin: true, userId: "" };

beforeEach(async () => {
  await resetDatabase();
  await ensureReferenceData();
  resetFakeWorld();
  forgetSiteCache();
  forgetFreePages();
  owner.userId = (await makeUser("owner@platform.test", { superAdmin: true })).id;
  site = await makeSite("clarence-williams");
  const first = await makeMember(site.id, "chair");
  const second = await makeMember(site.id, "co_chair");
  actor = first.user.id;
  chair = first.member.id;
  coChair = second.member.id;
  for (const [memberId, firstName, lastName, slug] of [
    [chair, "Clarence", "Williams", "clarence-williams"],
    [coChair, "Laird", "Carmichael", "laird-carmichael"],
  ]) {
    await platformDb().insert(schema.chairProfiles).values({ siteId: site.id, memberId, firstName, lastName });
    await platformDb().insert(schema.chairPages).values({ siteId: site.id, memberId, mode: "own", slug });
  }
  await switchOn(site.id, "site_names");
});

const add = (label: string, memberId: string | null = null, at = site) => addSiteName({ site: at, label, memberId, actorUserId: actor });
const rows = async (siteId = site.id) =>
  (await platformDb().select().from(schema.siteAddresses).where(eq(schema.siteAddresses.siteId, siteId)))
    .sort((a, b) => a.position - b.position)
    .map((row) => ({ at: row.position, label: row.label, main: row.isMain, shows: row.shows }));
const idOf = async (label: string | null, siteId = site.id) => (await platformDb().select().from(schema.siteAddresses).where(eq(schema.siteAddresses.siteId, siteId))).find((row) => row.label === label && (label !== null || row.position === 0))!.id;
const card = async () => (await loadMoreDomains(site, await getSiteFeatures(site.id)))!;
async function visit(host: string, path: string) {
  const response = (await proxy(new NextRequest(`http://${host}${path}`, { headers: { host } }), {} as NextFetchEvent))!;
  return { status: response.status, location: response.headers.get("location") };
}

describe("a name under the main domain", () => {
  it("is off until the super admin switches it on, and never in a free account", async () => {
    await switchOn(site.id, "site_names", false);
    await expect(add("alpharetta")).rejects.toThrow("not switched on");
    expect(await loadMoreDomains(site, await getSiteFeatures(site.id))).toBeNull();
    await switchOn(site.id, "site_names");
    await setAccountLevel({ siteId: site.id, level: "free", actorUserId: owner.userId, how: "by_hand" });
    await expect(add("alpharetta")).rejects.toThrow("not switched on");
    expect(await rows()).toHaveLength(1);
  });

  it("shows the whole site at once, with nothing to set up", async () => {
    expect(await add(" Alpharetta ")).toBe("alpharetta.platform.test");
    expect((await findSiteByHost("alpharetta.platform.test"))?.id).toBe(site.id);
    expect(await rows()).toEqual([
      { at: 0, label: null, main: true, shows: "site" },
      { at: 4, label: "alpharetta", main: false, shows: "site" },
    ]);
    // The whole address may be typed, too.
    expect(await add("roswell.platform.test")).toBe("roswell.platform.test");
    expect(await card()).toMatchObject({
      mayAdd: false,
      mayChooseMain: true,
      names: { root: "platform.test", mayAddForSite: true },
      addresses: [
        { name: "alpharetta.platform.test", kind: "name", isMain: false, mayBeMain: true },
        { name: "roswell.platform.test", kind: "name" },
        { name: "clarence-williams.platform.test", kind: "starter", isMain: true },
      ],
    });
  });

  it("belongs to the first site that takes it, and is never a site's own address or a kept name", async () => {
    await add("alpharetta");
    const other = await makeSite("bravo");
    await switchOn(other.id, "site_names");
    await expect(add("alpharetta", null, other)).rejects.toThrow("Another site already has that name.");
    await expect(add("clarence-williams", null, other)).rejects.toThrow("Another site already has that name.");
    await expect(add("bravo", null, other)).rejects.toThrow("already your site's own address");
    for (const [label, message] of [["admin", "reserved"], ["app", "reserved"], ["Bad Name!", "lowercase letters"], ["", "short name"], ["ce-4321", "Vistage"]] as const) {
      await expect(add(label, null, other), label).rejects.toThrow(message);
    }
    expect(await rows(other.id)).toHaveLength(1);
    // Nor can a new site be made at a name somebody holds, by the form or by the database.
    expect(await slugIsFree("alpharetta")).toBe(false);
    await expect(createChairSite({ siteName: "A", slug: "alpharetta", chairName: "A B", chairEmail: "a@b.test", createdByUserId: null })).rejects.toThrow("Another site already uses that address.");
    await expect(platformDb().insert(schema.sites).values({ slug: "alpharetta", name: "Sneaky" })).rejects.toThrow();
    await expect(platformDb().update(schema.siteAddresses).set({ label: "bravo" }).where(eq(schema.siteAddresses.label, "alpharetta"))).rejects.toThrow();
  });

  it("two sites asking for one name at once: one gets it", async () => {
    const other = await makeSite("bravo");
    await switchOn(other.id, "site_names");
    const tries = await Promise.allSettled([add("macon"), add("macon", null, other)]);
    expect(tries.filter((one) => one.status === "fulfilled")).toHaveLength(1);
    expect(await listHeldNames(owner)).toHaveLength(1);
  });

  it("holds three names for the whole site at most, and one for each chair's page", async () => {
    for (const label of ["one-city", "two-city", "three-city"]) await add(label);
    await expect(add("four-city")).rejects.toThrow("three names for the whole site");
    await add("clarence-w", chair);
    await expect(add("clarence-again", chair)).rejects.toThrow("already on clarence-w.platform.test");
    await add("laird-carmichael", coChair);
    expect((await rows()).map((row) => row.at)).toEqual([0, 4, 5, 6, 7, 8]);
    const { member: helper } = await makeMember(site.id, "assistant");
    await expect(add("helper", helper.id)).rejects.toThrow("no page of their own");
  });
});

describe("the owner's own three addresses", () => {
  /** alpharetta for the group, and each chair's name for their own page. */
  async function setUp() {
    await add("alpharetta");
    await makeMainDomain({ site, addressId: await idOf("alpharetta"), actorUserId: actor });
    await add("laird-carmichael", coChair);
    await setAddressShows({ site, addressId: await idOf(null), memberId: chair, actorUserId: actor });
  }

  it("the group's name is the main address, and each chair's name shows their own page", async () => {
    // The card offers each chair their own name, and the first chair already has it: it is the site's own address.
    expect((await card()).names!.forChairs).toEqual([
      { memberId: chair, name: "Clarence Williams", label: "clarence-williams-2" },
      { memberId: coChair, name: "Laird Carmichael", label: "laird-carmichael" },
    ]);
    await setUp();
    expect(await primaryAddress(site)).toBe("alpharetta.platform.test");
    expect((await loadSiteDomain(site)).mainAddress).toBe("alpharetta.platform.test");
    expect(await ownPageAt("clarence-williams.platform.test")).toMatchObject({ memberId: chair, address: "clarence-williams.platform.test" });
    expect(await ownPageAt("laird-carmichael.platform.test")).toMatchObject({ memberId: coChair, address: "laird-carmichael.platform.test" });
    expect(await ownPageAt("alpharetta.platform.test")).toBeNull();
    // A page of the site that was shared at the old address leads on to the main one.
    expect(await visit("clarence-williams.platform.test", "/meetings/ce-march-2027?a=1")).toEqual({ status: 307, location: "http://alpharetta.platform.test/meetings/ce-march-2027?a=1" });
    expect((await visit("laird-carmichael.platform.test", "/")).location).toBeNull();
    expect((await visit("alpharetta.platform.test", "/meetings/x")).location).toBeNull();
    expect((await card()).names!.forChairs).toEqual([]);
  });

  it("the main name always shows the whole site, and stays the main one when a domain connects", async () => {
    await setUp();
    await expect(setAddressShows({ site, addressId: await idOf("alpharetta"), memberId: chair, actorUserId: actor })).rejects.toThrow("The main address shows the whole site");
    await expect(makeMainDomain({ site, addressId: await idOf("laird-carmichael"), actorUserId: actor })).rejects.toThrow("shows the whole site");
    for (const name of ["own.test", "www.own.test"]) fakeAddDns({ type: "CNAME", name, content: "customers.platform.test" });
    await checkSiteDomain({ site, domain: "own.test", actorUserId: actor });
    expect((await findSiteByHost("own.test"))?.id).toBe(site.id);
    // Only the chair changes a main address they chose.
    expect(await primaryAddress(site)).toBe("alpharetta.platform.test");
    expect((await rows()).filter((row) => row.main).map((row) => row.label)).toEqual(["alpharetta"]);
  });

  it("removed, the site is at its starter address again, showing the whole site", async () => {
    await setUp();
    await removeSiteName({ site, addressId: await idOf("alpharetta"), actorUserId: actor });
    expect(await findSiteByHost("alpharetta.platform.test")).toBeNull();
    expect(await primaryAddress(site)).toBe("clarence-williams.platform.test");
    expect((await rows())[0]).toEqual({ at: 0, label: null, main: true, shows: "site" });
    expect(await ownPageAt("clarence-williams.platform.test")).toBeNull();
    // Laird's name still shows his page, and another site may now take the group's name.
    expect(await ownPageAt("laird-carmichael.platform.test")).not.toBeNull();
    const other = await makeSite("bravo");
    await switchOn(other.id, "site_names");
    expect(await add("alpharetta", null, other)).toBe("alpharetta.platform.test");
  });

  it("switched off, every name keeps answering with the whole site, and can be removed", async () => {
    await setUp();
    await switchOn(site.id, "site_names", false);
    forgetSiteCache();
    expect((await findSiteByHost("laird-carmichael.platform.test"))?.id).toBe(site.id);
    expect(await ownPageAt("laird-carmichael.platform.test")).toBeNull();
    expect(await primaryAddress(site)).toBe("alpharetta.platform.test");
    const view = await card();
    expect(view.names).toBeNull();
    expect(view.addresses.map((address) => address.kind)).toEqual(["name", "name", "starter"]);
    await removeSiteName({ site, addressId: await idOf("laird-carmichael"), actorUserId: actor });
    expect(await rows()).toHaveLength(2);
  });

  it("a free account's names lead to its one page on the main domain", async () => {
    await ensureMainSite({ name: "CEO Advisory Group" });
    const [group] = await platformDb().insert(schema.groups).values({ siteId: site.id, city: "Alpharetta", state: "GA", programId: "ce" }).returning();
    await platformDb().insert(schema.groupChairs).values({ siteId: site.id, groupId: group.id, memberId: chair });
    await setUp();
    await setAccountLevel({ siteId: site.id, level: "free", actorUserId: owner.userId, how: "by_hand" });
    for (const host of ["alpharetta.platform.test", "laird-carmichael.platform.test", "clarence-williams.platform.test"]) {
      expect((await visit(host, "/")).location, host).toBe("http://platform.test/of/ga/alpharetta/chief-executive/clarence-williams");
    }
    // Moved up again, each name is what it was.
    await setAccountLevel({ siteId: site.id, level: "paid", actorUserId: owner.userId, how: "by_hand" });
    expect((await visit("alpharetta.platform.test", "/")).location).toBeNull();
    expect(await ownPageAt("laird-carmichael.platform.test")).not.toBeNull();
  });
});

describe("moving a name", () => {
  it("is the super admin's alone, and leaves the site it left at its own address", async () => {
    await add("alpharetta");
    await makeMainDomain({ site, addressId: await idOf("alpharetta"), actorUserId: actor });
    const other = await makeSite("bravo");
    const addressId = await idOf("alpharetta");
    await expect(moveSiteName({ isSuperAdmin: false, userId: actor }, { addressId, toSiteId: other.id })).rejects.toThrow();
    await expect(listHeldNames({ isSuperAdmin: false })).rejects.toThrow();
    expect(await listHeldNames(owner)).toMatchObject([{ label: "alpharetta", address: "alpharetta.platform.test", siteSlug: "clarence-williams", isMain: true, shows: "site" }]);

    expect(await moveSiteName(owner, { addressId, toSiteId: other.id })).toEqual({ label: "alpharetta", from: site.name, to: other.name });
    expect((await findSiteByHost("alpharetta.platform.test"))?.id).toBe(other.id);
    expect(await primaryAddress(site)).toBe("clarence-williams.platform.test");
    // It arrives as one more address, not as the other site's main one.
    expect(await primaryAddress(other)).toBe("bravo.platform.test");
    expect(await rows(other.id)).toEqual([
      { at: 0, label: null, main: true, shows: "site" },
      { at: 4, label: "alpharetta", main: false, shows: "site" },
    ]);
    const lines = (await platformDb().select().from(schema.auditLog)).map((line) => line.action).filter((action) => action.startsWith("name.moved"));
    expect(lines.sort()).toEqual(["name.moved_away", "name.moved_here"]);
  });

  it("is refused to a free account, to the platform's own site, and to the site that holds it", async () => {
    await add("alpharetta");
    const addressId = await idOf("alpharetta");
    const free = await makeSite("free");
    await setAccountLevel({ siteId: free.id, level: "free", actorUserId: owner.userId, how: "by_hand" });
    const main = await ensureMainSite({ name: "CEO Advisory Group" });
    await expect(moveSiteName(owner, { addressId, toSiteId: free.id })).rejects.toThrow("has a free account");
    await expect(moveSiteName(owner, { addressId, toSiteId: main.id })).rejects.toThrow("Choose a chair site.");
    await expect(moveSiteName(owner, { addressId, toSiteId: site.id })).rejects.toThrow("already holds the name");
    expect((await findSiteByHost("alpharetta.platform.test"))?.id).toBe(site.id);
  });
});
