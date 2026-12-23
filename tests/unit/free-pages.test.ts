import type { NextFetchEvent } from "next/server";
import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { freePathFor, readFreePath, stateSegment, typeSegment } from "@/features/free-pages/rules";
import { sitemapEntries } from "@/features/front-page/sitemap";
import { submitInterviewRequest } from "@/features/interview/requests";
import { saveProfile } from "@/features/settings/profile";
import { setAccountLevel } from "@/server/account-levels";
import { ensureMainSite, ensureReferenceData } from "@/server/bootstrap";
import { platformDb, schema } from "@/server/db/client";
import { getSiteFeatures } from "@/server/features";
import { findFreePage, forgetFreePages, freeAddressFor, freePathOf, freeTargetFor, settleFreeAddress } from "@/server/free-pages";
import { resetFakeWorld } from "@/server/services/fake-world";
import { forgetSiteCache } from "@/server/tenancy/sites";
import proxy from "@/proxy";
import { makeMember, makeSite, makeUser, resetDatabase } from "./helpers";

/** A free chair's page, at its address on the main domain. */

const ROOT = "platform.test";
let main: Awaited<ReturnType<typeof ensureMainSite>>;
let actor: string;

beforeEach(async () => {
  await resetDatabase();
  await ensureReferenceData();
  resetFakeWorld();
  forgetSiteCache();
  forgetFreePages();
  main = await ensureMainSite({ name: "CEO Advisory Group" });
  actor = (await makeUser("owner@platform.test", { superAdmin: true })).id;
});

/** A free account with its chair named, and a group where it meets. */
async function freeChair(slug: string, first: string, last: string, group: { city: string; state: string; programId?: string; customType?: string } | null = { city: "Alpharetta", state: "GA", programId: "ce" }) {
  const site = await makeSite(slug);
  const { user, member } = await makeMember(site.id, "chair", `chair@${slug}.test`);
  await platformDb().insert(schema.chairProfiles).values({ siteId: site.id, memberId: member.id, firstName: first, lastName: last });
  if (group) {
    const [made] = await platformDb()
      .insert(schema.groups)
      .values({ siteId: site.id, city: group.city, state: group.state, ...(group.customType ? { customType: group.customType } : { programId: group.programId ?? "ce" }) })
      .returning();
    await platformDb().insert(schema.groupChairs).values({ siteId: site.id, groupId: made.id, memberId: member.id });
  }
  await setAccountLevel({ siteId: site.id, level: "free", actorUserId: actor, how: "by_hand" });
  return { site, user, member };
}
const level = (siteId: string, to: "free" | "paid" | "complimentary") => setAccountLevel({ siteId, level: to, actorUserId: actor, how: "by_hand" });
async function visit(host: string, path: string, method = "GET") {
  const response = (await proxy(new NextRequest(`http://${host}${path}`, { method, headers: { host } }), {} as NextFetchEvent))!;
  return { status: response.status, location: response.headers.get("location") };
}
function form(changes: Record<string, string> = {}): FormData {
  const data = new FormData();
  const fields = { from: "chair", name: "Pat Prospect", email: "pat@prospect.test", phone: "(404) 555-0199", company: "Prospect Works", title: "CEO", employees: "11 to 50", revenue: "$5M to $20M", message: "", consent: "yes", website: "", ...changes };
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

describe("the address formula", () => {
  it("is state, city, group type and name, in words a visitor would use", () => {
    const facts = { name: "Jane Doe", city: "Alpharetta", state: "GA", programId: "ce", programShort: "CE", customType: null };
    expect(freePathFor(facts)).toBe("ga/alpharetta/chief-executive/jane-doe");
    expect(freePathFor({ ...facts, state: "Georgia", city: "St. Louis" })).toBe("ga/st-louis/chief-executive/jane-doe");
    expect(freePathFor({ ...facts, programId: "ke" })).toBe("ga/alpharetta/key-group/jane-doe");
    expect(freePathFor({ ...facts, programId: null, customType: "Family business owners" })).toBe("ga/alpharetta/family-business-owners/jane-doe");
    // A program the platform has no visitor's name for: its short name, without Vistage's.
    expect(typeSegment({ programId: "zz", programShort: "Vistage Worldwide", customType: null })).toBe("worldwide");
    expect(typeSegment({ programId: null, programShort: null, customType: "" })).toBe("ceo-group");
    expect([stateSegment(" georgia "), stateSegment("ga"), stateSegment("Ontario")]).toEqual(["ga", "ga", "ontario"]);
  });

  it("waits for what it needs: a name, a city and a state", () => {
    const facts = { name: "Jane Doe", city: "Alpharetta", state: "GA", programId: "ce", programShort: "CE", customType: null };
    for (const missing of [{ name: " " }, { city: "" }, { state: "" }, { name: "Interview" }]) expect(freePathFor({ ...facts, ...missing }), JSON.stringify(missing)).toBeNull();
  });

  it("reads an address back, and nothing that is not one", () => {
    expect(readFreePath("/of/ga/alpharetta/chief-executive/jane-doe")).toEqual({ path: "ga/alpharetta/chief-executive/jane-doe", form: false });
    expect(readFreePath("/of/ga/alpharetta/chief-executive/jane-doe/interview")).toEqual({ path: "ga/alpharetta/chief-executive/jane-doe", form: true });
    for (const other of ["/of/ga", "/of/ga/alpharetta", "/of/ga/alpharetta/chief-executive", "/of/ga/alpharetta/chief-executive/jane-doe/contact", "/of/GA/alpharetta/x/jane", "/of/ga/../x/jane", "/chair/jane-doe", "/of/a/b/c/d/interview/more"]) {
      expect(readFreePath(other), other).toBeNull();
    }
  });
});

describe("a free account's address", () => {
  it("is given once the chair has a name and a group, with the page itself", async () => {
    const { site, member } = await freeChair("jane", "Jane", "Doe");
    expect(await freePathOf(site.id)).toBe("ga/alpharetta/chief-executive/jane-doe");
    expect(await freeAddressFor(site.id)).toEqual({ host: ROOT, path: "/of/ga/alpharetta/chief-executive/jane-doe" });
    // The page was made with it, as "on my own site".
    expect(await platformDb().select().from(schema.chairPages)).toMatchObject([{ memberId: member.id, mode: "own", slug: "jane-doe" }]);
    expect(await findFreePage("ga/alpharetta/chief-executive/jane-doe")).toEqual({ siteId: site.id, memberId: member.id, movedTo: null, fullAccount: false });
  });

  it("says what is still missing, in words for the chair", async () => {
    const nameless = await freeChair("nameless", "", "");
    expect(await freeAddressFor(nameless.site.id)).toEqual({ missing: "Add your first and last name on Profile & integrations." });
    const groupless = await freeChair("groupless", "Gus", "Gray", null);
    expect(await freeAddressFor(groupless.site.id)).toEqual({ missing: "Add a group with its city and state under Groups you chair, below." });
    expect(await platformDb().select().from(schema.freePageAddresses)).toEqual([]);
  });

  it("never clashes: the name ends every address, and the same name in the same place gets a number", async () => {
    const first = await freeChair("one", "Jane", "Doe");
    const second = await freeChair("two", "Jane", "Doe");
    const elsewhere = await freeChair("three", "Jane", "Doe", { city: "Roswell", state: "GA" });
    const other = await freeChair("four", "John", "Roe");
    expect([await freePathOf(first.site.id), await freePathOf(second.site.id), await freePathOf(elsewhere.site.id), await freePathOf(other.site.id)]).toEqual([
      "ga/alpharetta/chief-executive/jane-doe",
      "ga/alpharetta/chief-executive/jane-doe-2",
      "ga/roswell/chief-executive/jane-doe",
      "ga/alpharetta/chief-executive/john-roe",
    ]);
    // Settling again changes nothing, and the numbered one keeps its number.
    await settleFreeAddress(second.site.id);
    expect(await freePathOf(second.site.id)).toBe("ga/alpharetta/chief-executive/jane-doe-2");
    expect(await platformDb().select().from(schema.freePageAddresses)).toHaveLength(4);
  });

  it("many chairs of one name at once still get one address each", async () => {
    const sites = [];
    for (const slug of ["a", "b", "c", "d"]) {
      const site = await makeSite(slug);
      const { member } = await makeMember(site.id, "chair", `chair@${slug}.test`);
      await platformDb().insert(schema.chairProfiles).values({ siteId: site.id, memberId: member.id, firstName: "Sam", lastName: "Same" });
      const [group] = await platformDb().insert(schema.groups).values({ siteId: site.id, city: "Macon", state: "GA", programId: "ce" }).returning();
      await platformDb().insert(schema.groupChairs).values({ siteId: site.id, groupId: group.id, memberId: member.id });
      await platformDb().update(schema.sites).set({ accountLevel: "free" }).where(eq(schema.sites.id, site.id));
      sites.push(site);
    }
    await Promise.all(sites.map((site) => settleFreeAddress(site.id)));
    const paths = (await platformDb().select().from(schema.freePageAddresses)).map((row) => row.path).sort();
    expect(paths).toEqual(["ga/macon/chief-executive/sam-same", "ga/macon/chief-executive/sam-same-2", "ga/macon/chief-executive/sam-same-3", "ga/macon/chief-executive/sam-same-4"]);
  });

  it("follows the chair's name, and an address already shared leads on to the new one", async () => {
    const { site, member, user } = await freeChair("jane", "Jane", "Doe");
    await saveProfile({
      siteId: site.id,
      memberId: member.id,
      actorUserId: user.id,
      values: { firstName: "Jane", lastName: "Smith", title: "", company: "", phone: "", publicEmail: "", cityState: "", linkedinUrl: "", bookingUrl: "", shortBio: "" },
    });
    expect(await freePathOf(site.id)).toBe("ga/alpharetta/chief-executive/jane-smith");
    expect(await findFreePage("ga/alpharetta/chief-executive/jane-doe")).toMatchObject({ siteId: site.id, movedTo: "ga/alpharetta/chief-executive/jane-smith" });
    // Nobody else is ever given the address she had.
    const next = await freeChair("next", "Jane", "Doe");
    expect(await freePathOf(next.site.id)).toBe("ga/alpharetta/chief-executive/jane-doe-2");
    // Back to her first name: her first address is hers to take back.
    await platformDb().update(schema.chairProfiles).set({ lastName: "Doe" }).where(eq(schema.chairProfiles.memberId, member.id));
    await settleFreeAddress(site.id);
    expect(await freePathOf(site.id)).toBe("ga/alpharetta/chief-executive/jane-doe");
  });

  it("belongs to a free account only, and waits for the chair who moves up and back", async () => {
    const full = await makeSite("full");
    await settleFreeAddress(full.id);
    await settleFreeAddress(main.id);
    expect(await platformDb().select().from(schema.freePageAddresses)).toEqual([]);

    const { site } = await freeChair("jane", "Jane", "Doe");
    await level(site.id, "paid");
    expect(await freePathOf(site.id)).toBeNull();
    expect(await findFreePage("ga/alpharetta/chief-executive/jane-doe")).toMatchObject({ siteId: site.id, fullAccount: true });
    await level(site.id, "free");
    expect(await freePathOf(site.id)).toBe("ga/alpharetta/chief-executive/jane-doe");
    expect(await findFreePage("ga/alpharetta/chief-executive/jane-doe")).toMatchObject({ fullAccount: false, movedTo: null });
    expect(await findFreePage("ga/alpharetta/chief-executive/nobody")).toBeNull();
  });
});

describe("what a visitor gets", () => {
  it("the name held for a free account leads to its page on the main domain, and to its form", async () => {
    await freeChair("jane", "Jane", "Doe");
    expect(await freeTargetFor("jane.platform.test")).toEqual({ host: ROOT, path: "/of/ga/alpharetta/chief-executive/jane-doe" });
    for (const path of ["/", "/chair/jane-doe", "/meetings/any?a=1"]) {
      expect(await visit("jane.platform.test", path), path).toEqual({ status: 307, location: "http://platform.test/of/ga/alpharetta/chief-executive/jane-doe" });
    }
    expect((await visit("jane.platform.test", "/interview?from=chair")).location).toBe("http://platform.test/of/ga/alpharetta/chief-executive/jane-doe/interview");
    // Files, a form being sent, the main domain itself and every full account stay where they are.
    expect((await visit("jane.platform.test", "/files/x/y")).location).toBeNull();
    expect((await visit("jane.platform.test", "/", "POST")).location).toBeNull();
    expect((await visit(ROOT, "/of/ga/alpharetta/chief-executive/jane-doe")).location).toBeNull();
    await makeSite("full");
    expect((await visit("full.platform.test", "/")).location).toBeNull();
  });

  it("a free account with no address yet shows nothing, and leads nowhere", async () => {
    const { site } = await freeChair("gus", "Gus", "Gray", null);
    expect((await visit("gus.platform.test", "/")).location).toBeNull();
    const features = await getSiteFeatures(site.id);
    expect(features.isOn("front_page")).toBe(false);
  });

  it("is on the main domain's page list, with every other free page and no full account's", async () => {
    await freeChair("jane", "Jane", "Doe");
    await freeChair("john", "John", "Roe", { city: "Macon", state: "Georgia", customType: "Family business" });
    const paid = await freeChair("paid", "Pia", "Paid");
    await level(paid.site.id, "paid");
    const entries = (await sitemapEntries(main, await getSiteFeatures(main.id))).map((entry) => entry.url);
    expect(entries).toEqual(["https://platform.test/", "https://platform.test/of/ga/alpharetta/chief-executive/jane-doe", "https://platform.test/of/ga/macon/family-business/john-roe"]);
  });
});

describe("a request from a free chair's page", () => {
  it("is that chair's: it lands on their board, without the city and state the main site asks", async () => {
    const { site } = await freeChair("jane", "Jane", "Doe");
    const { state } = await submitInterviewRequest(ROOT, "203.0.113.9", form(), "/of/ga/alpharetta/chief-executive/jane-doe/interview");
    expect(state).toEqual({ status: "sent" });
    const leads = await platformDb().select().from(schema.leads);
    expect(leads).toMatchObject([{ siteId: site.id, name: "Pat Prospect", source: "chair", arrivedOn: ROOT, city: null, state: null }]);
  });

  it("on the main site's own form it is still the main site's, with a city and a state", async () => {
    await freeChair("jane", "Jane", "Doe");
    const refused = await submitInterviewRequest(ROOT, "203.0.113.9", form({ from: "front" }), "/interview");
    expect(refused.state.errors).toHaveProperty("city");
    await submitInterviewRequest(ROOT, "203.0.113.9", form({ from: "front", city: "Atlanta", state: "GA" }), "/interview");
    expect(await platformDb().select().from(schema.leads)).toMatchObject([{ siteId: main.id, city: "Atlanta", state: "GA" }]);
  });

  it("is refused at an address that is no longer a free chair's page, and never reads the page from a field", async () => {
    const { site } = await freeChair("jane", "Jane", "Doe");
    // A field naming the page changes nothing: only the address asked for counts.
    const data = form({ from: "front" });
    data.set("asked", "/of/ga/alpharetta/chief-executive/jane-doe/interview");
    expect((await submitInterviewRequest(ROOT, "203.0.113.9", data, "/interview")).state.status).toBe("error");
    await level(site.id, "paid");
    expect((await submitInterviewRequest(ROOT, "203.0.113.9", form(), "/of/ga/alpharetta/chief-executive/jane-doe/interview")).state.status).toBe("error");
    expect((await submitInterviewRequest(ROOT, "203.0.113.9", form(), "/of/ga/alpharetta/chief-executive/nobody/interview")).state.status).toBe("error");
    // On a chair's own address the page asked for is of no interest.
    expect((await submitInterviewRequest("jane.platform.test", "203.0.113.9", form(), "/of/ga/alpharetta/chief-executive/nobody/interview")).state.status).toBe("sent");
    expect((await platformDb().select().from(schema.leads)).map((lead) => lead.siteId)).toEqual([site.id]);
  });
});
