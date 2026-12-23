import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { areaPath, areaTitle } from "@/features/admin/areas/rules";
import { createArea, loadAreas, removeArea, saveArea, setAreaLinks } from "@/features/admin/areas/store";
import { readAreaPath } from "@/features/area-pages/rules";
import { sitemapEntries } from "@/features/front-page/sitemap";
import { loadFrontPageView, PUBLIC_LINKS } from "@/features/front-page/view";
import { setAccountLevel } from "@/server/account-levels";
import { chairsWithPlaces, findAreaPage, listPublishedAreas } from "@/server/area-pages";
import { ensureMainSite, ensureReferenceData } from "@/server/bootstrap";
import { platformDb, schema } from "@/server/db/client";
import { getSiteFeatures } from "@/server/features";
import { forgetFreePages } from "@/server/free-pages";
import { resetFakeWorld } from "@/server/services/fake-world";
import { forgetSiteCache } from "@/server/tenancy/sites";
import { makeMember, makeSite, makeUser, resetDatabase, switchOn } from "./helpers";

/** Area pages: the chairs in one place, on the platform's own site, as the super admin arranged them. */

let main: Awaited<ReturnType<typeof ensureMainSite>>;
const owner = { isSuperAdmin: true, userId: "" };
const stranger = { isSuperAdmin: false, userId: "" };

beforeEach(async () => {
  await resetDatabase();
  await ensureReferenceData();
  resetFakeWorld();
  forgetSiteCache();
  forgetFreePages();
  main = await ensureMainSite({ name: "CEO Advisory Group" });
  owner.userId = (await makeUser("owner@platform.test", { superAdmin: true })).id;
  stranger.userId = owner.userId;
});

/** A chair site with its chair named, with a page of their own. */
async function chair(slug: string, first: string, last: string, level: "free" | "paid" = "paid") {
  const site = await makeSite(slug);
  const { member } = await makeMember(site.id, "chair", `chair@${slug}.test`);
  await platformDb().insert(schema.chairProfiles).values({ siteId: site.id, memberId: member.id, firstName: first, lastName: last, title: "Vistage Chair", cityState: "Alpharetta, GA", shortBio: `${first} chairs a group.` });
  await platformDb().insert(schema.chairPages).values({ siteId: site.id, memberId: member.id, mode: "own", slug: `${first}-${last}`.toLowerCase() });
  const [group] = await platformDb().insert(schema.groups).values({ siteId: site.id, city: "Alpharetta", state: "GA", programId: "ce" }).returning();
  await platformDb().insert(schema.groupChairs).values({ siteId: site.id, groupId: group.id, memberId: member.id });
  if (level === "free") await setAccountLevel({ siteId: site.id, level: "free", actorUserId: owner.userId, how: "by_hand" });
  return { site, memberId: member.id };
}
const area = (changes: Partial<{ state: string; city: string; type: string }> = {}) => createArea(owner, { state: "GA", city: "Alpharetta", type: "", ...changes });

describe("an area page's address", () => {
  it("is a step up from the chairs' own: the state, the city and, for a narrower page, the group type", () => {
    expect(areaPath({ state: "GA", city: "Alpharetta", type: "" })).toBe("ga/alpharetta");
    expect(areaPath({ state: "GA", city: "St. Louis", type: "Chief executive" })).toBe("ga/st-louis/chief-executive");
    expect(areaPath({ state: "GA", city: "!!!", type: "" })).toBeNull();
    expect(areaTitle({ state: "GA", city: "Alpharetta", type: "" })).toBe("CEO peer groups in Alpharetta, Georgia");
    expect(areaTitle({ state: "GA", city: "Alpharetta", type: "Key group" })).toBe("Key group groups in Alpharetta, Georgia");
    expect([readAreaPath("/of/ga/alpharetta"), readAreaPath("/of/ga/alpharetta/chief-executive")]).toEqual(["ga/alpharetta", "ga/alpharetta/chief-executive"]);
    for (const other of ["/of/ga", "/of/ga/alpharetta/chief-executive/jane-doe", "/of/GA/alpharetta", "/chair/x/y"]) expect(readAreaPath(other), other).toBeNull();
  });
});

describe("making an area page", () => {
  it("is the super admin's alone", async () => {
    stranger.isSuperAdmin = false;
    const made = await area();
    await expect(createArea(stranger, { state: "GA", city: "Macon", type: "" })).rejects.toThrow();
    await expect(loadAreas(stranger)).rejects.toThrow();
    await expect(saveArea(stranger, made.id, { title: "X page", intro: "", memberIds: [], published: false })).rejects.toThrow();
    await expect(removeArea(stranger, made.id)).rejects.toThrow();
    await expect(setAreaLinks(stranger, true)).rejects.toThrow();
    expect(await platformDb().select().from(schema.areaPages)).toHaveLength(1);
  });

  it("starts unpublished with nobody on it, and there is one page for a place", async () => {
    const made = await area();
    expect(made).toMatchObject({ path: "ga/alpharetta", title: "CEO peer groups in Alpharetta, Georgia", published: false, memberIds: [] });
    await expect(area()).rejects.toThrow("There is already a page for that area.");
    await expect(area({ state: "ZZ" })).rejects.toThrow("Check the fields marked below.");
    expect((await area({ type: "Chief executive" })).path).toBe("ga/alpharetta/chief-executive");
    // Nothing a visitor can open yet.
    expect(await findAreaPage("ga/alpharetta")).toBeNull();
    expect(await listPublishedAreas()).toEqual([]);
  });

  it("offers every chair with a page of their own to lead to, and nobody else", async () => {
    const paid = await chair("paid", "Pia", "Paid");
    const free = await chair("free", "Fay", "Free", "free");
    // No page of their own: the page Vistage provides.
    const vistage = await chair("vistage", "Vic", "Vistage");
    await platformDb().update(schema.chairPages).set({ mode: "vistage" }).where(eq(schema.chairPages.memberId, vistage.memberId));
    // A free chair whose page has no address yet.
    const lost = await chair("lost", "Lou", "Lost", "free");
    await platformDb().delete(schema.freePageAddresses).where(eq(schema.freePageAddresses.siteId, lost.site.id));
    const off = await chair("off", "Oli", "Off");
    await switchOn(off.site.id, "chair_page", false);

    const chairs = await chairsWithPlaces();
    expect(chairs.map((one) => [one.name, one.place])).toEqual([
      ["Fay Free", { kind: "free", path: "ga/alpharetta/chief-executive/fay-free" }],
      ["Pia Paid", { kind: "site", address: "paid.platform.test", slug: "pia-paid" }],
    ]);
    expect(chairs[0]).toMatchObject({ memberId: free.memberId, title: "Vistage Chair", city: "Alpharetta, GA", bio: "Fay chairs a group." });
    expect((await loadAreas(owner)).chairs.map((one) => one.memberId).sort()).toEqual([free.memberId, paid.memberId].sort());
  });

  it("shows only who the super admin put on it, in their order, once published", async () => {
    const one = await chair("one", "Ann", "One");
    const two = await chair("two", "Bob", "Two", "free");
    await chair("three", "Cat", "Three");
    const made = await area();
    await expect(saveArea(owner, made.id, { title: made.title, intro: "", memberIds: [], published: true })).rejects.toThrow("Put at least one chair on the page");
    await saveArea(owner, made.id, { title: "CEO peer groups in Alpharetta", intro: "Meet the chairs in Alpharetta.", memberIds: [two.memberId, one.memberId], published: false });
    expect(await findAreaPage("ga/alpharetta")).toBeNull();
    await saveArea(owner, made.id, { title: "CEO peer groups in Alpharetta", intro: "Meet the chairs in Alpharetta.", memberIds: [two.memberId, one.memberId], published: true });

    const page = (await findAreaPage("ga/alpharetta"))!;
    expect(page).toMatchObject({ title: "CEO peer groups in Alpharetta", intro: "Meet the chairs in Alpharetta." });
    expect(page.chairs.map((each) => each.name)).toEqual(["Bob Two", "Ann One"]);
    expect((await loadAreas(owner)).areas).toMatchObject([{ path: "ga/alpharetta", published: true, memberIds: [two.memberId, one.memberId] }]);
    // Somebody who is not a chair with a page cannot be put on it.
    const { member: helper } = await makeMember(one.site.id, "assistant");
    await expect(saveArea(owner, made.id, { title: "T page", intro: "", memberIds: [helper.id], published: true })).rejects.toThrow("no longer has a page of their own");
  });

  it("a chair who leaves, or whose page goes, is off the page by themselves; nobody is ever added that way", async () => {
    const one = await chair("one", "Ann", "One");
    const two = await chair("two", "Bob", "Two");
    const made = await area();
    await saveArea(owner, made.id, { title: made.title, intro: "", memberIds: [one.memberId, two.memberId], published: true });
    await chair("late", "Lea", "Late");
    await platformDb().update(schema.chairPages).set({ mode: "vistage" }).where(eq(schema.chairPages.memberId, one.memberId));
    expect((await findAreaPage("ga/alpharetta"))!.chairs.map((each) => each.name)).toEqual(["Bob Two"]);
    await platformDb().delete(schema.sites).where(eq(schema.sites.id, two.site.id));
    expect((await findAreaPage("ga/alpharetta"))!.chairs).toEqual([]);
    await removeArea(owner, made.id);
    expect(await findAreaPage("ga/alpharetta")).toBeNull();
    expect(await platformDb().select().from(schema.areaPageChairs)).toEqual([]);
  });
});

describe("how an area page is found", () => {
  it("is on the main site's page list once published, and linked from its front page only with the switch on", async () => {
    const one = await chair("one", "Ann", "One");
    const made = await area();
    const urls = async () => (await sitemapEntries(main, await getSiteFeatures(main.id))).map((entry) => entry.url);
    expect(await urls()).toEqual(["https://platform.test/"]);
    await saveArea(owner, made.id, { title: made.title, intro: "", memberIds: [one.memberId], published: true });
    expect(await urls()).toEqual(["https://platform.test/", "https://platform.test/of/ga/alpharetta"]);

    const front = async () => (await loadFrontPageView(main, "published", PUBLIC_LINKS)).view.areas;
    expect(await front()).toEqual([]);
    await setAreaLinks(owner, true);
    expect(await front()).toEqual([{ title: "CEO peer groups in Alpharetta, Georgia", href: "/of/ga/alpharetta" }]);
    // A chair's own site never has the links, whatever the switches say.
    expect((await loadFrontPageView(one.site, "published", PUBLIC_LINKS)).view.areas).toEqual([]);
    await setAreaLinks(owner, false);
    expect(await front()).toEqual([]);
  });
});
