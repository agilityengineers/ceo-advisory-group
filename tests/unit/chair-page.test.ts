import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { chairLink } from "@/features/chair-page/links";
import {
  chairPageSchema,
  freePageName,
  joinName,
  pageNameProblem,
  quoteAttribution,
  splitName,
  storyRepeats,
  suggestPageName,
  trimmedStory,
  type ChairPageInput,
} from "@/features/chair-page/rules";
import { ChairPageError, loadChairPageSetup, loadPrograms, loadPublicChairPage, saveChairPage } from "@/features/chair-page/store";
import { groupLink, loadTargets, mainButton, NO_TARGETS, type Targets } from "@/features/chair-page/targets";
import { loadPublicChairs } from "@/features/front-page/chairs";
import { defaultSettings } from "@/features/front-page/settings";
import { buildView, loadFrontPageView, PUBLIC_LINKS, previewLinks } from "@/features/front-page/view";
import { profileSchema, saveProfile } from "@/features/settings/profile";
import { loadProfile } from "@/features/settings/queries";
import { makeSiteContext } from "@/server/auth/guards";
import { platformDb, schema, siteDb } from "@/server/db/client";
import { getSiteFeatures } from "@/server/features";
import { fakeWorld, resetFakeWorld } from "@/server/services/fake-world";
import { makeMember, makeSite, resetDatabase, switchOn } from "./helpers";

const png = (name = "me.png") =>
  new File([Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)])], name, {
    type: "image/png",
  });

const blankProfile = {
  firstName: "",
  lastName: "",
  title: "",
  company: "",
  phone: "",
  publicEmail: "",
  cityState: "",
  linkedinUrl: "",
  bookingUrl: "",
  shortBio: "",
};

/** What the screen sends, with only what a test cares about filled in. */
function input(memberId: string, changes: Partial<Record<keyof ChairPageInput, unknown>> = {}): ChairPageInput {
  return chairPageSchema.parse({
    memberId,
    mode: "own",
    vistageUrl: "",
    name: "Ann Lee",
    cityState: "",
    tagline: "",
    story: "",
    approach: "",
    experience: [],
    groups: [],
    slug: "ann-lee",
    showVideo: false,
    videoLink: "",
    showQuote: false,
    quoteText: "",
    quoteName: "",
    quoteTitle: "",
    quoteCompany: "",
    showVistageLink: false,
    mainButton: "interview",
    ...changes,
  });
}

async function addPrograms() {
  const program = (id: string, short: string, hasProgram: boolean, sort: number) => ({
    id,
    name: `${short} Program`,
    short,
    label: "",
    headline: "",
    lead: "",
    who: "",
    format: "",
    blurb: "",
    exploreUrl: "",
    hasProgram,
    askRevenue: true,
    sort,
  });
  await platformDb()
    .insert(schema.programs)
    .values([program("ce", "Chief Executive", true, 1), program("ta", "Trusted Advisor", true, 2), program("custom", "Custom event", false, 9)]);
}

async function world() {
  const site = await makeSite("alpha");
  const chair = await makeMember(site.id, "chair", "ann@platform.test");
  const save = (changes: Partial<Record<keyof ChairPageInput, unknown>> = {}, photo?: File, aboutPicture?: File) =>
    saveChairPage({ siteId: site.id, values: input(chair.member.id, changes), photo, aboutPicture, actorUserId: chair.user.id, coChairsOn: true });
  return { site, chair, save };
}

/** The fields a refused save marks, by name. */
async function refusal(work: Promise<unknown>): Promise<Record<string, string>> {
  const error = await work.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(ChairPageError);
  return (error as ChairPageError).errors;
}

describe("chair page rules", () => {
  it("turns a name into a page name and checks one that was typed", () => {
    expect(suggestPageName("Clarence Williams")).toBe("clarence-williams");
    expect(suggestPageName("  José  O'Neil-Smith Jr. ")).toBe("jose-o-neil-smith-jr");
    expect(suggestPageName("!!!")).toBe("");

    expect(pageNameProblem("clarence-williams")).toBeNull();
    expect(pageNameProblem("a")).toBeNull();
    expect(pageNameProblem("")).toMatch(/Enter a page name/);
    for (const bad of ["Clarence", "clarence williams", "-clarence", "clarence-", "clar/ence", "clarence.williams", "../admin", "a b"]) {
      expect(pageNameProblem(bad), bad).toMatch(/lowercase letters, numbers and hyphens/);
    }
    expect(pageNameProblem("a".repeat(61))).toMatch(/60 characters/);
    expect(pageNameProblem("a".repeat(60))).toBeNull();
  });

  it("finds a free page name by adding the first number that is not taken", () => {
    expect(freePageName("ann-lee", new Set())).toBe("ann-lee");
    expect(freePageName("ann-lee", new Set(["ann-lee"]))).toBe("ann-lee-2");
    expect(freePageName("ann-lee", new Set(["ann-lee", "ann-lee-2"]))).toBe("ann-lee-3");
    expect(freePageName("", new Set())).toBe("chair");
    const long = "a".repeat(60);
    expect(freePageName(long, new Set([long]))).toHaveLength(60);
    expect(pageNameProblem(freePageName(long, new Set([long])))).toBeNull();
  });

  it("splits the one Name field so it reads back as typed", () => {
    expect(splitName("Clarence Williams")).toEqual({ firstName: "Clarence", lastName: "Williams" });
    expect(splitName("  Mary   Ann  Smith ")).toEqual({ firstName: "Mary", lastName: "Ann Smith" });
    expect(splitName("Cher")).toEqual({ firstName: "Cher", lastName: "" });
    for (const name of ["Clarence Williams", "Mary Ann Smith", "Cher"]) {
      const { firstName, lastName } = splitName(name);
      expect(joinName(firstName, lastName)).toBe(name);
    }
  });

  it("reads what the screen sends: tidy text, web links only, a limit on groups", () => {
    const member = "00000000-0000-4000-8000-000000000001";
    const parsed = input(member, {
      name: "  Ann   Lee ",
      vistageUrl: "vistage.com/chairs/ann.lee",
      slug: " Ann-Lee ",
      story: "First.\r\n\r\nSecond.  ",
      experience: ["  Led  a company ", ""],
    });
    expect(parsed).toMatchObject({
      name: "Ann Lee",
      vistageUrl: "https://vistage.com/chairs/ann.lee",
      slug: "ann-lee",
      story: "First.\n\nSecond.",
      experience: ["Led a company", ""],
    });

    const refused = (changes: Partial<Record<keyof ChairPageInput, unknown>>) =>
      chairPageSchema.safeParse({ ...input(member), ...changes }).success === false;
    expect(refused({ vistageUrl: "javascript:alert(1)" })).toBe(true);
    expect(refused({ vistageUrl: "https://user:pass@vistage.com/" })).toBe(true);
    expect(refused({ vistageUrl: "not a link" })).toBe(true);
    expect(refused({ mode: "elsewhere" })).toBe(true);
    expect(refused({ mainButton: "buy" })).toBe(true);
    expect(refused({ memberId: "1 or 1=1" })).toBe(true);
    expect(refused({ tagline: "x".repeat(201) })).toBe(true);
    const group = { internalName: "Group", programId: "ce", customType: "", description: "", linksTo: "meeting" };
    expect(refused({ groups: Array.from({ length: 13 }, () => group) })).toBe(true);
    expect(refused({ groups: [{ ...group, chairIds: ["not-a-chair"] }] })).toBe(true);
    expect(refused({ groups: [{ ...group, linksTo: "https://elsewhere.example" }] })).toBe(true);
  });

  it("finds a story that repeats how the group runs, and suggests it without those sentences", () => {
    const laird =
      "I grew up in Atlanta. I became a Vistage Chair in 2023. Each month I lead confidential conversations among CEOs. Between meetings, I meet one-on-one with each member and hold them to their commitments, because accountability turns advice into results.";
    expect(storyRepeats(laird)).toEqual(["the monthly meetings", "one-to-ones", "accountability"]);
    expect(trimmedStory(laird)).toBe("I grew up in Atlanta. I became a Vistage Chair in 2023.");
    expect(trimmedStory("First paragraph.\n\nWe meet monthly.\n\nLast one.")).toBe("First paragraph.\n\nLast one.");
    expect(storyRepeats("I ran a manufacturing company for fifteen years.")).toEqual([]);
  });

  it("prints a quote's name, title and company, leaving out what was not given", () => {
    expect(quoteAttribution({ name: "Pat Roe", title: "CEO", company: "Acme" })).toBe("Pat Roe, CEO, Acme");
    expect(quoteAttribution({ name: "Pat Roe", title: "", company: "Acme" })).toBe("Pat Roe, Acme");
    expect(quoteAttribution({ name: "", title: "", company: "" })).toBe("");
  });
});

describe("chairLink: where About the chair goes", () => {
  const on = { chairPageOn: true };

  it("goes to the chair's own page when they built one", () => {
    expect(chairLink({ page: { mode: "own", slug: "ann-lee" }, vistageUrl: "https://vistage.com/ann" }, on)).toEqual({
      href: "/chair/ann-lee",
      external: false,
    });
    // Away from the site's own address, the link carries that address.
    expect(chairLink({ page: { mode: "own", slug: "ann-lee" } }, { ...on, origin: "https://ann.example.com" })).toEqual({
      href: "https://ann.example.com/chair/ann-lee",
      external: false,
    });
  });

  it("opens the Vistage page in a new tab when they chose that", () => {
    expect(chairLink({ page: { mode: "vistage", slug: "ann-lee" }, vistageUrl: "https://vistage.com/ann" }, on)).toEqual({
      href: "https://vistage.com/ann",
      external: true,
    });
  });

  it("is absent when there is nothing to link to, or the feature is off", () => {
    expect(chairLink({ page: null, vistageUrl: "https://vistage.com/ann" }, on)).toBeNull();
    expect(chairLink({ vistageUrl: "https://vistage.com/ann" }, on)).toBeNull();
    expect(chairLink({ page: { mode: "vistage", slug: "ann-lee" }, vistageUrl: "" }, on)).toBeNull();
    expect(chairLink({ page: { mode: "vistage", slug: "ann-lee" }, vistageUrl: "javascript:alert(1)" }, on)).toBeNull();
    const off = { chairPageOn: false };
    expect(chairLink({ page: { mode: "own", slug: "ann-lee" } }, off)).toBeNull();
    expect(chairLink({ page: { mode: "vistage", slug: "ann-lee" }, vistageUrl: "https://vistage.com/ann" }, off)).toBeNull();
  });

  it("is what the front page templates draw, one link per chair", () => {
    const chair = (name: string, page: { mode: "own" | "vistage"; slug: string } | null, vistageUrl = "") => ({
      name,
      title: "Vistage Chair",
      phone: "",
      email: "",
      bio: "",
      linkedinUrl: "",
      vistageUrl,
      bookingUrl: "",
      photoUrl: null,
      page,
    });
    const chairs = [chair("Ann Lee", { mode: "own", slug: "ann-lee" }), chair("Ben Ray", { mode: "vistage", slug: "ben-ray" }, "https://vistage.com/ben")];
    const settings = { ...defaultSettings(), chairsMode: "co" as const };
    const base = { siteName: "Site", settings, chairs, articles: [], links: PUBLIC_LINKS };

    expect(buildView(base).chairs.map((c) => c.about)).toEqual([
      { href: "/chair/ann-lee", external: false },
      { href: "https://vistage.com/ben", external: true },
    ]);
    expect(buildView({ ...base, chairPageOn: false }).chairs.map((c) => c.about)).toEqual([null, null]);
    // The preview lives on the app's address, so it links to the real page on the site.
    expect(buildView({ ...base, links: previewLinks("site", "https://site.example.com") }).chairs[0].about).toEqual({
      href: "https://site.example.com/chair/ann-lee",
      external: false,
    });
  });
});

describe("a chair page's links wait for their targets", () => {
  const group = { id: "g1", memberId: "m1", programId: "ce", linksTo: "meeting" as const };
  const advisors = { ...group, id: "g2", programId: "ta", linksTo: "advisors" as const };

  it("shows no group link until the page it leads to exists", () => {
    expect(groupLink(group, NO_TARGETS)).toBeNull();
    expect(groupLink(advisors, NO_TARGETS)).toBeNull();
  });

  it("links a group to its next meeting page or to the Trusted Advisors page once they exist", () => {
    const targets: Targets = {
      nextMeetingForGroup: (g) => (g.id === "g1" ? "/meetings/next-ce" : null),
      nextMeetingForChair: () => "/meetings/next-ce",
      advisorsPage: "/trusted-advisors",
    };
    expect(groupLink(group, targets)).toEqual({ href: "/meetings/next-ce", label: "See the next meeting" });
    expect(groupLink(advisors, targets)).toEqual({ href: "/trusted-advisors", label: "Meet the Trusted Advisors" });
    // A group with no meeting coming up has no link, even though other groups do.
    expect(groupLink({ ...group, id: "g9" }, targets)).toBeNull();
    // Linked to the Trusted Advisors page, a group never borrows a meeting page.
    expect(groupLink(advisors, { ...targets, advisorsPage: null })).toBeNull();
  });

  it("books a CEO interview from the main button until the chair has a meeting page", () => {
    const links = { interview: "/interview" };
    const interview = { label: "Book a CEO interview", top: "#next", bottom: "/interview" };
    expect(mainButton("interview", "m1", NO_TARGETS, links)).toEqual(interview);
    expect(mainButton("meeting", "m1", NO_TARGETS, links)).toEqual(interview);
    const targets: Targets = { ...NO_TARGETS, nextMeetingForChair: (id) => (id === "m1" ? "/meetings/next" : null) };
    expect(mainButton("meeting", "m1", targets, links)).toEqual({ label: "See my next meeting", top: "/meetings/next", bottom: "/meetings/next" });
    expect(mainButton("meeting", "m2", targets, links)).toEqual(interview);
    expect(mainButton("interview", "m1", targets, links)).toEqual(interview);
  });

  it("offers nothing from meeting pages or the Trusted Advisors page before those are built", async () => {
    await resetDatabase();
    const site = await makeSite("alpha");
    const targets = await loadTargets(site, await getSiteFeatures(site.id));
    expect(targets.advisorsPage).toBeNull();
    expect(targets.nextMeetingForChair("m1")).toBeNull();
    expect(targets.nextMeetingForGroup(group)).toBeNull();
  });
});

describe("chair pages", () => {
  beforeEach(async () => {
    await resetDatabase();
    resetFakeWorld();
  });

  it("starts each chair with a page name made from their name, and nothing live", async () => {
    const { site, chair } = await world();
    await saveProfile({
      siteId: site.id,
      memberId: chair.member.id,
      values: profileSchema.parse({ ...blankProfile, firstName: "Ann", lastName: "Lee", cityState: "Austin, TX" }),
      actorUserId: chair.user.id,
    });
    const setup = await loadChairPageSetup(site.id, chair.member.id);
    expect(setup).toMatchObject({ saved: false, mode: "own", slug: "ann-lee", name: "Ann Lee", cityState: "Austin, TX", groups: [], experience: [] });

    // Nothing was saved yet, so there is no page and no link.
    expect(await loadPublicChairPage(site.id, "ann-lee")).toBeNull();
    expect((await loadPublicChairs(site.id))[0].page).toBeNull();
    expect(await platformDb().select().from(schema.chairPages)).toEqual([]);
  });

  it("keeps one page per chair, on that chair's site only", async () => {
    const { site, chair, save } = await world();
    const other = await makeSite("bravo");
    const bob = await makeMember(other.id, "chair", "bob@platform.test");

    await save({ tagline: "I work with founders." });
    await save({ tagline: "I work with owners." });
    const rows = await platformDb().select().from(schema.chairPages);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ siteId: site.id, memberId: chair.member.id, slug: "ann-lee", mode: "own", tagline: "I work with owners." });

    expect(await loadPublicChairPage(site.id, "ann-lee")).toMatchObject({ name: "Ann Lee", tagline: "I work with owners." });
    // The same address on another site is that site's business.
    expect(await loadPublicChairPage(other.id, "ann-lee")).toBeNull();
    await saveChairPage({ siteId: other.id, values: input(bob.member.id, { name: "Bob Roe", slug: "ann-lee" }), actorUserId: bob.user.id, coChairsOn: true });
    expect(await loadPublicChairPage(other.id, "ann-lee")).toMatchObject({ name: "Bob Roe" });
    expect(await loadPublicChairPage(site.id, "ann-lee")).toMatchObject({ name: "Ann Lee" });
  });

  it("refuses a member of another site, an assistant, and a chair who was removed", async () => {
    const { site, chair, save } = await world();
    const other = await makeSite("bravo");
    const bob = await makeMember(other.id, "chair", "bob@platform.test");
    const amy = await makeMember(site.id, "assistant");

    for (const memberId of [bob.member.id, amy.member.id]) {
      await expect(saveChairPage({ siteId: site.id, values: input(memberId), actorUserId: chair.user.id, coChairsOn: true })).rejects.toThrow(
        "That chair is not part of this site.",
      );
      expect(await loadChairPageSetup(site.id, memberId)).toBeNull();
    }
    expect(await platformDb().select().from(schema.chairPages)).toEqual([]);

    // A chair who leaves the site takes their page with them.
    await save();
    expect(await loadPublicChairPage(site.id, "ann-lee")).not.toBeNull();
    await platformDb().update(schema.siteMembers).set({ status: "removed" }).where(eq(schema.siteMembers.id, chair.member.id));
    expect(await loadPublicChairPage(site.id, "ann-lee")).toBeNull();
    expect(await loadPublicChairs(site.id)).toEqual([]);
  });

  it("checks the page name and keeps it unique on the site", async () => {
    const { site, chair, save } = await world();
    const coChair = await makeMember(site.id, "co_chair", "ben@platform.test");
    const saveBen = (changes: Partial<Record<keyof ChairPageInput, unknown>>) =>
      saveChairPage({ siteId: site.id, values: input(coChair.member.id, { name: "Ben Ray", ...changes }), actorUserId: coChair.user.id, coChairsOn: true });

    expect(await refusal(save({ slug: "" }))).toEqual({ slug: "Enter a page name, such as your own name." });
    expect((await refusal(save({ slug: "ann lee" }))).slug).toMatch(/lowercase letters, numbers and hyphens/);
    expect((await refusal(save({ slug: "ann/../lee" }))).slug).toMatch(/lowercase letters, numbers and hyphens/);
    expect((await refusal(save({ slug: "a".repeat(61) }))).slug).toMatch(/60 characters/);
    expect(await refusal(save({ name: "" }))).toEqual({ name: "Enter your name. It is the heading of your page." });
    expect(await platformDb().select().from(schema.chairPages)).toEqual([]);

    await save({ slug: "Ann-Lee" });
    expect((await loadChairPageSetup(site.id, chair.member.id))?.slug).toBe("ann-lee");

    // The co-chair cannot take the same name, even while the chair's page points at Vistage.
    expect(await refusal(saveBen({ slug: "ann-lee" }))).toEqual({
      slug: "Another chair on this site already uses that page name. Choose another.",
    });
    await save({ mode: "vistage" });
    expect((await refusal(saveBen({ slug: "ann-lee" }))).slug).toMatch(/already uses that page name/);
    await saveBen({ slug: "ben-ray" });

    // A chair may change their own page name; the old address stops working.
    await save({ slug: "ann" });
    expect(await loadPublicChairPage(site.id, "ann-lee")).toBeNull();
    expect(await loadPublicChairPage(site.id, "ann")).toMatchObject({ name: "Ann Lee" });
    // Saving again with the same name is not a clash with oneself.
    await save({ slug: "ann" });

    // Odd addresses find nothing and never reach the database as a pattern.
    for (const odd of ["Ann", "ann%", "ann'--", "", "a".repeat(200), "../ann"]) {
      expect(await loadPublicChairPage(site.id, odd), odd).toBeNull();
    }
  });

  it("suggests a different page name when two chairs share a name", async () => {
    const { site, chair, save } = await world();
    const twin = await makeMember(site.id, "co_chair", "twin@platform.test");
    await saveProfile({
      siteId: site.id,
      memberId: twin.member.id,
      values: profileSchema.parse({ ...blankProfile, firstName: "Ann", lastName: "Lee" }),
      actorUserId: chair.user.id,
    });
    await save();
    expect((await loadChairPageSetup(site.id, twin.member.id))?.slug).toBe("ann-lee-2");

    // Choosing the Vistage page without ever building one still keeps a free name for later.
    await saveChairPage({
      siteId: site.id,
      values: input(twin.member.id, { mode: "vistage", slug: "", vistageUrl: "https://www.vistage.com/chairs/ann2" }),
      actorUserId: twin.user.id,
      coChairsOn: true,
    });
    const rows = await platformDb().select().from(schema.chairPages).where(eq(schema.chairPages.memberId, twin.member.id));
    expect(rows[0]).toMatchObject({ mode: "vistage", slug: "ann-lee-2" });
  });

  it("edits the same name, city, photo and Vistage link as Profile & integrations", async () => {
    const { site, chair, save } = await world();
    await saveProfile({
      siteId: site.id,
      memberId: chair.member.id,
      values: profileSchema.parse({ ...blankProfile, firstName: "Mary Ann", lastName: "Smith", cityState: "Reno, NV", phone: "(555) 010-1000", title: "Vistage Chair" }),
      actorUserId: chair.user.id,
    });

    // Chair page shows what the profile holds.
    expect(await loadChairPageSetup(site.id, chair.member.id)).toMatchObject({ name: "Mary Ann Smith", cityState: "Reno, NV", photoUrl: null });

    // Saving here without touching the name leaves the profile's own first and last name alone.
    await save({ name: "Mary Ann Smith", cityState: "Sparks, NV", slug: "mary-ann-smith", vistageUrl: "vistage.com/chairs/mas" }, png());
    const profile = await loadProfile(site.id, chair.member.id);
    expect(profile).toMatchObject({ firstName: "Mary Ann", lastName: "Smith", cityState: "Sparks, NV", phone: "(555) 010-1000", title: "Vistage Chair" });
    expect(profile.photoUrl).toMatch(/^\/files\/[0-9a-f-]{36}\/me\.png$/);
    expect(await platformDb().select().from(schema.chairProfiles)).toHaveLength(1);

    // The front page reads the same profile.
    const [publicChair] = await loadPublicChairs(site.id);
    expect(publicChair).toMatchObject({ name: "Mary Ann Smith", vistageUrl: "https://vistage.com/chairs/mas", photoUrl: profile.photoUrl });

    // A new name typed here becomes the profile's name.
    await save({ name: "Maria Smith-Jones", slug: "mary-ann-smith", vistageUrl: "https://vistage.com/chairs/mas" });
    expect(await loadProfile(site.id, chair.member.id)).toMatchObject({ firstName: "Maria", lastName: "Smith-Jones", cityState: "" });
    expect(await loadPublicChairPage(site.id, "mary-ann-smith")).toMatchObject({ name: "Maria Smith-Jones", firstName: "Maria", phone: "(555) 010-1000" });

    // And a change on Profile & integrations shows here and on the page, with the photo kept.
    await saveProfile({
      siteId: site.id,
      memberId: chair.member.id,
      values: profileSchema.parse({ ...blankProfile, firstName: "Mia", lastName: "Jones", cityState: "Boise, ID" }),
      actorUserId: chair.user.id,
    });
    expect(await loadChairPageSetup(site.id, chair.member.id)).toMatchObject({
      name: "Mia Jones",
      cityState: "Boise, ID",
      photoUrl: profile.photoUrl,
      vistageUrl: "https://vistage.com/chairs/mas",
    });
    expect(await loadPublicChairPage(site.id, "mary-ann-smith")).toMatchObject({ name: "Mia Jones", cityState: "Boise, ID", photoUrl: profile.photoUrl });
  });

  it("refuses a photo that is not a picture, and saves nothing with it", async () => {
    const { site, chair, save } = await world();
    const fake = new File([Buffer.from("<script>alert(1)</script>")], "me.png", { type: "image/png" });
    await expect(save({ tagline: "New line" }, fake)).rejects.toThrow(/does not look like/);
    expect(await platformDb().select().from(schema.chairPages)).toEqual([]);
    expect((await loadProfile(site.id, chair.member.id)).photoUrl).toBeNull();
  });

  it("gives a chair with no profile yet a profile when they save", async () => {
    const { site, chair, save } = await world();
    expect(await platformDb().select().from(schema.chairProfiles)).toEqual([]);
    await save({ name: "Ann Lee", cityState: "Austin, TX" });
    expect(await loadProfile(site.id, chair.member.id)).toMatchObject({ firstName: "Ann", lastName: "Lee", cityState: "Austin, TX" });
  });

  it("with the Vistage page chosen there is no page here, and the link goes to Vistage", async () => {
    const { site, chair, save } = await world();
    await save({ tagline: "I work with founders.", story: "My story.", vistageUrl: "https://www.vistage.com/chairs/ann.lee" });
    const on = { chairPageOn: true };
    expect(chairLink((await loadPublicChairs(site.id))[0], on)).toEqual({ href: "/chair/ann-lee", external: false });

    // Only the choice and the link are saved; what was built is kept for a change of mind.
    await save({ mode: "vistage", vistageUrl: "https://www.vistage.com/chairs/ann.lee", tagline: "", story: "", name: "", slug: "" });
    expect(await loadPublicChairPage(site.id, "ann-lee")).toBeNull();
    expect(chairLink((await loadPublicChairs(site.id))[0], on)).toEqual({ href: "https://www.vistage.com/chairs/ann.lee", external: true });
    expect(await loadChairPageSetup(site.id, chair.member.id)).toMatchObject({
      saved: true,
      mode: "vistage",
      slug: "ann-lee",
      name: "Ann Lee",
      tagline: "I work with founders.",
      story: "My story.",
    });

    // The Vistage page chosen with no link: nothing to point at.
    await save({ mode: "vistage", vistageUrl: "" });
    expect(chairLink((await loadPublicChairs(site.id))[0], on)).toBeNull();

    // Back to a page on their own site: it is there again, as it was.
    await save({ tagline: "I work with founders.", story: "My story." });
    expect(await loadPublicChairPage(site.id, "ann-lee")).toMatchObject({ tagline: "I work with founders.", story: "My story." });
  });

  it("with the feature off the screen is closed and the front page drops its links", async () => {
    const { site, chair, save } = await world();
    await save();
    const viewer = {
      userId: chair.user.id,
      email: chair.user.email,
      name: "Ann Lee",
      isSuperAdmin: false,
      memberships: [{ siteId: site.id, siteSlug: site.slug, siteName: site.name, memberId: chair.member.id, role: "chair" as const, capabilities: null }],
    } as unknown as Parameters<typeof makeSiteContext>[0];

    const on = await loadFrontPageView(site, "published", PUBLIC_LINKS, { articles: false });
    expect(on.view.chairs[0].about).toEqual({ href: "/chair/ann-lee", external: false });
    expect(makeSiteContext(viewer, site, await getSiteFeatures(site.id))?.can("chair_page.edit")).toBe(true);

    await switchOn(site.id, "chair_page", false);
    const off = await loadFrontPageView(site, "published", PUBLIC_LINKS, { articles: false });
    expect(off.view.chairs[0].about).toBeNull();
    const features = await getSiteFeatures(site.id);
    expect(features.isOn("chair_page")).toBe(false);
    expect(makeSiteContext(viewer, site, features)?.can("chair_page.edit")).toBe(false);
    // The page itself is kept, ready for when the feature comes back.
    expect(await platformDb().select().from(schema.chairPages)).toHaveLength(1);
  });

  it("adds, edits, reorders and removes the groups a chair leads", async () => {
    const { site, chair, save } = await world();
    await addPrograms();
    expect(await loadPrograms(site.id)).toEqual([
      { id: "ce", short: "Chief Executive" },
      { id: "ta", short: "Trusted Advisor" },
    ]);

    const ce = { internalName: "CEO Peer Group 42", programId: "ce", customType: "", description: "For CEOs. Meets monthly.", linksTo: "meeting" };
    const ta = { internalName: "Advisors 7", programId: "ta", customType: "", description: "", linksTo: "advisors" };
    await save({ groups: [ce, ta] });
    let groups = (await loadChairPageSetup(site.id, chair.member.id))!.groups;
    expect(groups).toMatchObject([
      { internalName: "CEO Peer Group 42", type: "Chief Executive", programId: "ce", description: "For CEOs. Meets monthly.", linksTo: "meeting" },
      { internalName: "Advisors 7", type: "Trusted Advisor", programId: "ta", linksTo: "advisors" },
    ]);
    const [first, second] = groups;

    // Edit one, add one with a type of the chair's own, and put the new one first.
    const own = { internalName: "Women Who Lead", programId: null, customType: "Leadership circle", description: "", linksTo: "meeting" };
    await save({ groups: [own, { ...ce, id: first.id, internalName: "CEO Group 42", linksTo: "advisors" }, { ...ta, id: second.id }] });
    groups = (await loadChairPageSetup(site.id, chair.member.id))!.groups;
    expect(groups.map((g) => [g.internalName, g.type, g.linksTo])).toEqual([
      ["Women Who Lead", "Leadership circle", "meeting"],
      ["CEO Group 42", "Chief Executive", "advisors"],
      ["Advisors 7", "Trusted Advisor", "advisors"],
    ]);
    // Edited groups are the same rows; later steps attach meeting pages to them.
    expect(groups[1].id).toBe(first.id);
    expect(groups[2].id).toBe(second.id);
    // Visitors read only public names: with none given, the generic wording, never the Vistage name.
    expect((await loadPublicChairPage(site.id, "ann-lee"))!.groups.map((g) => g.title)).toEqual(["Leadership circle group", "Chief Executive group", "Trusted Advisor group"]);
    expect(JSON.stringify((await loadPublicChairPage(site.id, "ann-lee"))!.groups)).not.toMatch(/CEO Group 42|Advisors 7|Women Who Lead/);

    // Remove two.
    await save({ groups: [{ ...ta, id: second.id }] });
    expect((await loadChairPageSetup(site.id, chair.member.id))!.groups.map((g) => g.internalName)).toEqual(["Advisors 7"]);
    await save({ groups: [] });
    expect(await platformDb().select().from(schema.groups)).toEqual([]);

    // A type must be a real program or a label; a custom event is not a group type.
    expect(await refusal(save({ groups: [{ ...ce, programId: "nope" }] }))).toEqual({ "groups.0": "Choose a type for CEO Peer Group 42." });
    expect(await refusal(save({ groups: [ce, { ...own, customType: " " }] }))).toEqual({ "groups.1": "Choose a type for Women Who Lead." });
    expect(await refusal(save({ groups: [{ ...ce, programId: "custom" }] }))).toEqual({ "groups.0": "Choose a type for CEO Peer Group 42." });
    expect(await platformDb().select().from(schema.groups)).toEqual([]);
  });

  it("shares a group between the chairs who lead it, and never reaches another site's", async () => {
    const { site, chair, save } = await world();
    await addPrograms();
    const coChair = await makeMember(site.id, "co_chair", "ben@platform.test");
    const other = await makeSite("bravo");
    const bob = await makeMember(other.id, "chair", "bob@platform.test");
    const group = { internalName: "CE 7120", programId: "ce", customType: "", description: "", linksTo: "meeting" };
    // A new group is led by every chair of the site, unless the screen sends its own ticks.
    await save({ groups: [group] });
    const [shared] = (await loadChairPageSetup(site.id, chair.member.id))!.groups;
    expect(shared.chairMemberIds.sort()).toEqual([chair.member.id, coChair.member.id].sort());
    expect((await loadChairPageSetup(site.id, coChair.member.id))!.groups.map((g) => g.id)).toEqual([shared.id]);

    // Ben edits it from his own screen: it is the same group for Ann.
    await saveChairPage({
      siteId: site.id,
      values: input(coChair.member.id, { name: "Ben Ray", slug: "ben-ray", groups: [{ ...group, id: shared.id, publicName: "Alpharetta CEOs", chairIds: [chair.member.id, coChair.member.id] }] }),
      actorUserId: coChair.user.id,
      coChairsOn: true,
    });
    expect((await loadChairPageSetup(site.id, chair.member.id))!.groups[0]).toMatchObject({ id: shared.id, publicName: "Alpharetta CEOs" });

    // Ann unticks Ben: it leaves his list, and stays on hers.
    await save({ groups: [{ ...group, id: shared.id, publicName: "Alpharetta CEOs", chairIds: [chair.member.id] }] });
    expect((await loadChairPageSetup(site.id, coChair.member.id))!.groups).toEqual([]);
    expect((await loadChairPageSetup(site.id, chair.member.id))!.groups[0].chairMemberIds).toEqual([chair.member.id]);
    // A group needs a chair.
    expect(await refusal(save({ groups: [{ ...group, id: shared.id, chairIds: [] }] }))).toEqual({ "groups.0": "Tick at least one chair who leads CE 7120." });

    // Another site's group, sent by its id, is not touched: a new group is made here instead.
    await saveChairPage({ siteId: other.id, values: input(bob.member.id, { name: "Bob Roe", slug: "bob-roe", groups: [{ ...group, internalName: "Bob's group" }] }), actorUserId: bob.user.id, coChairsOn: true });
    const bobs = (await loadChairPageSetup(other.id, bob.member.id))!.groups[0];
    await save({ groups: [{ ...group, id: bobs.id, internalName: "Taken over" }] });
    expect((await loadChairPageSetup(other.id, bob.member.id))!.groups).toMatchObject([{ id: bobs.id, internalName: "Bob's group" }]);
    expect((await loadChairPageSetup(site.id, chair.member.id))!.groups.map((g) => g.internalName)).toEqual(["Taken over"]);

    // A group taken off the last list that held it is removed. One Ben still leads stays, now his alone; another site's stays.
    await save({ groups: [] });
    expect((await platformDb().select().from(schema.groups)).map((g) => g.internalName).sort()).toEqual(["Bob's group", "Taken over"]);
    expect((await loadChairPageSetup(site.id, coChair.member.id))!.groups.map((g) => [g.internalName, g.chairMemberIds])).toEqual([["Taken over", [coChair.member.id]]]);
  });

  it("refuses a public name or description that carries a group's Vistage number, and offers co-chairs only while Co-chairs is on", async () => {
    const { site, chair, save } = await world();
    await addPrograms();
    const coChair = await makeMember(site.id, "co_chair", "ben@platform.test");
    const group = { internalName: "TA 01533", programId: "ta", customType: "", description: "", linksTo: "advisors" };
    expect(await refusal(save({ groups: [{ ...group, publicName: "TA 01533 Alpharetta" }] }))).toEqual({ "groups.0": expect.stringMatching(/private/) });
    expect(await refusal(save({ groups: [{ ...group, description: "Group 01533 meets monthly." }] }))).toEqual({ "groups.0": expect.stringMatching(/private/) });

    await saveChairPage({
      siteId: site.id,
      values: input(chair.member.id, { groups: [{ ...group, chairIds: [chair.member.id, coChair.member.id] }] }),
      actorUserId: chair.user.id,
      coChairsOn: false,
    });
    expect((await loadChairPageSetup(site.id, chair.member.id))!.groups[0].chairMemberIds).toEqual([chair.member.id]);
  });

  it("keeps a video by its id, asks the video site once, and shows it only while switched on", async () => {
    const { site, chair, save } = await world();
    const lookups = () => fakeWorld().calls.filter((call) => call.startsWith("video.lookup"));

    // Not a video link: refused, and nothing is saved.
    for (const bad of ["https://example.com/me.mp4", "<script>alert(1)</script>", '<iframe src="https://evil.example/embed/abcDEF12345"></iframe>']) {
      expect(await refusal(save({ showVideo: true, videoLink: bad }))).toEqual({
        videoLink: "That is not a YouTube or Vimeo link we can read. Paste the video's link or its embed code.",
      });
    }
    expect(await platformDb().select().from(schema.chairPages)).toEqual([]);
    expect(lookups()).toEqual([]);

    await save({ showVideo: true, videoLink: "https://youtu.be/chairVIDEO1" });
    const page = await loadPublicChairPage(site.id, "ann-lee");
    expect(page?.video).toMatchObject({ provider: "youtube", videoId: "chairVIDEO1", title: "Sample YouTube video chairVIDEO1", channel: "Sample Channel" });
    expect(page?.video?.thumbnail).toMatch(/^\/files\/[0-9a-f-]{36}\/video-chairVIDEO1\.png$/);
    expect(await loadChairPageSetup(site.id, chair.member.id)).toMatchObject({
      showVideo: true,
      videoLink: "https://www.youtube.com/watch?v=chairVIDEO1",
      videoTitle: "Sample YouTube video chairVIDEO1",
    });
    expect(lookups()).toHaveLength(1);

    // Saved again with the same video, in any form of its link: the video site is not asked again.
    await save({ showVideo: true, videoLink: "https://www.youtube.com/watch?v=chairVIDEO1", tagline: "New line" });
    expect(lookups()).toHaveLength(1);

    // Switched off: kept, not shown.
    await save({ showVideo: false, videoLink: "this is ignored while the video is off" });
    expect((await loadPublicChairPage(site.id, "ann-lee"))?.video).toBeNull();
    expect((await loadChairPageSetup(site.id, chair.member.id))?.videoLink).toBe("https://www.youtube.com/watch?v=chairVIDEO1");

    // An embed code for another video: only its id is kept.
    await save({ showVideo: true, videoLink: '<iframe src="https://player.vimeo.com/video/99900002?h=abc123def4" onload="alert(1)"></iframe>' });
    const vimeo = (await loadPublicChairPage(site.id, "ann-lee"))?.video;
    expect(vimeo).toMatchObject({ provider: "vimeo", videoId: "99900002", hash: "abc123def4", thumbnail: "" });
    expect(JSON.stringify(vimeo)).not.toContain("onload");

    // Switched on with the link cleared: no video.
    await save({ showVideo: true, videoLink: "" });
    expect((await loadPublicChairPage(site.id, "ann-lee"))?.video).toBeNull();
    expect((await loadChairPageSetup(site.id, chair.member.id))?.videoLink).toBe("");
  });

  it("shows the chair's photo square until the chair chooses round, and accepts nothing else", async () => {
    const { site, chair, save } = await world();
    await save();
    expect((await loadPublicChairPage(site.id, "ann-lee"))?.photoShape).toBe("square");
    await save({ photoShape: "round" });
    expect((await loadPublicChairPage(site.id, "ann-lee"))?.photoShape).toBe("round");
    expect((await loadChairPageSetup(site.id, chair.member.id))?.photoShape).toBe("round");
    expect(() => input(chair.member.id, { photoShape: "oval" })).toThrow();
  });

  it("fills the space beside the story with a picture, or with the page's own video shown once", async () => {
    const { site, chair, save } = await world();
    expect((await loadPublicChairPage(site.id, "ann-lee")) ?? { aside: null }).toMatchObject({ aside: null });

    // A picture needs the picture and a few words about it.
    expect(await refusal(save({ aboutMedia: "picture" }))).toEqual({
      aboutPicture: "Choose a picture, or choose Nothing.",
      aboutPictureAlt: "Say in a few words what the picture shows, for people who cannot see it.",
    });
    expect(await refusal(save({ aboutMedia: "picture", aboutPictureAlt: "My group" }, undefined, new File([Buffer.from("<svg/>")], "x.png", { type: "image/png" })))).toMatchObject({
      aboutPicture: expect.stringMatching(/does not look like/),
    });
    await save({ aboutMedia: "picture", aboutPictureAlt: " Members of my group at our monthly meeting " }, undefined, png("group.png"));
    let page = await loadPublicChairPage(site.id, "ann-lee");
    expect(page?.aside).toMatchObject({ kind: "picture", alt: "Members of my group at our monthly meeting", url: expect.stringMatching(/^\/files\/[0-9a-f-]{36}\/group\.png$/) });
    // Saved again without a new file: the picture stays.
    await save({ aboutMedia: "picture", aboutPictureAlt: "My group", tagline: "New line" });
    expect((await loadChairPageSetup(site.id, chair.member.id))?.aboutPictureUrl).toBe((page?.aside as { url: string }).url);

    // The video moves up beside the story and is not shown again further down.
    expect(await refusal(save({ aboutMedia: "video" }))).toEqual({
      aboutMedia: "Switch on Video under Page options and paste its link, or choose another option.",
    });
    await save({ aboutMedia: "video", showVideo: true, videoLink: "https://youtu.be/chairVIDEO1" });
    page = await loadPublicChairPage(site.id, "ann-lee");
    expect(page?.aside).toMatchObject({ kind: "video", video: { provider: "youtube", videoId: "chairVIDEO1" } });
    expect(page?.video).toBeNull();

    // Nothing: the video goes back to its own section.
    await save({ aboutMedia: "none", showVideo: true, videoLink: "https://youtu.be/chairVIDEO1" });
    page = await loadPublicChairPage(site.id, "ann-lee");
    expect(page?.aside).toBeNull();
    expect(page?.video).toMatchObject({ videoId: "chairVIDEO1" });
  });

  it("shows the member's quote, the Vistage button and the experience lines only when there is something to show", async () => {
    const { site, save } = await world();
    await save({
      showQuote: true,
      quoteText: "Ann asks the question nobody else will.",
      quoteName: "Pat Roe",
      quoteTitle: "CEO",
      quoteCompany: "Acme",
      showVistageLink: true,
      vistageUrl: "https://www.vistage.com/chairs/ann.lee",
      experience: ["Led a company", "", "  ", "Ten years chairing"],
      mainButton: "meeting",
    });
    expect(await loadPublicChairPage(site.id, "ann-lee")).toMatchObject({
      quote: { text: "Ann asks the question nobody else will.", name: "Pat Roe", title: "CEO", company: "Acme" },
      vistageUrl: "https://www.vistage.com/chairs/ann.lee",
      experience: ["Led a company", "Ten years chairing"],
      mainButton: "meeting",
    });

    // Switched off, or switched on with nothing in it.
    await save({ showQuote: false, quoteText: "Ann asks the question nobody else will.", showVistageLink: false, vistageUrl: "https://www.vistage.com/chairs/ann.lee" });
    expect(await loadPublicChairPage(site.id, "ann-lee")).toMatchObject({ quote: null, vistageUrl: "" });
    await save({ showQuote: true, quoteText: "", showVistageLink: true, vistageUrl: "" });
    expect(await loadPublicChairPage(site.id, "ann-lee")).toMatchObject({ quote: null, vistageUrl: "" });
  });

  it("records who saved a chair page", async () => {
    const { site, chair, save } = await world();
    await save();
    const audit = await platformDb().select().from(schema.auditLog).where(eq(schema.auditLog.action, "chair_page.saved"));
    expect(audit).toMatchObject([{ siteId: site.id, actorUserId: chair.user.id, targetId: chair.member.id, metadata: { mode: "own", slug: "ann-lee" } }]);
  });
});

describe("chair pages and groups belong to one site", () => {
  beforeEach(resetDatabase);

  async function twoSites() {
    await addPrograms();
    const a = await makeSite("alpha");
    const b = await makeSite("bravo");
    const ann = await makeMember(a.id, "chair", "ann@platform.test");
    const bob = await makeMember(b.id, "chair", "bob@platform.test");
    const group = { internalName: "Group", programId: "ce", customType: "", description: "", linksTo: "meeting" };
    await saveChairPage({ siteId: a.id, values: input(ann.member.id, { groups: [group] }), actorUserId: ann.user.id, coChairsOn: true });
    await saveChairPage({ siteId: b.id, values: input(bob.member.id, { name: "Bob Roe", slug: "bob-roe", groups: [group] }), actorUserId: bob.user.id, coChairsOn: true });
    const [pageB] = await platformDb().select().from(schema.chairPages).where(eq(schema.chairPages.siteId, b.id));
    const [groupB] = await platformDb().select().from(schema.groups).where(eq(schema.groups.siteId, b.id));
    return { a, b, ann, bob, pageB, groupB };
  }

  it("shows a site only its own chair pages and groups when the query has no site filter", async () => {
    const { a, ann } = await twoSites();
    const pages = await siteDb(a.id, (tx) => tx.select().from(schema.chairPages));
    expect(pages.map((p) => p.memberId)).toEqual([ann.member.id]);
    const groups = await siteDb(a.id, (tx) => tx.select().from(schema.groups));
    expect(groups.map((g) => g.siteId)).toEqual([a.id]);
  });

  it("finds nothing, and changes nothing, when asked for another site's page or group by its id", async () => {
    const { a, pageB, groupB } = await twoSites();
    expect(await siteDb(a.id, (tx) => tx.select().from(schema.chairPages).where(eq(schema.chairPages.id, pageB.id)))).toEqual([]);
    expect(await siteDb(a.id, (tx) => tx.select().from(schema.groups).where(eq(schema.groups.id, groupB.id)))).toEqual([]);

    expect(
      await siteDb(a.id, (tx) => tx.update(schema.chairPages).set({ tagline: "defaced" }).where(eq(schema.chairPages.id, pageB.id)).returning()),
    ).toEqual([]);
    expect(await siteDb(a.id, (tx) => tx.update(schema.groups).set({ internalName: "defaced" }).where(eq(schema.groups.id, groupB.id)).returning())).toEqual([]);
    expect(await siteDb(a.id, (tx) => tx.select().from(schema.groupChairs).where(eq(schema.groupChairs.groupId, groupB.id)))).toEqual([]);
    expect(await siteDb(a.id, (tx) => tx.delete(schema.chairPages).where(eq(schema.chairPages.id, pageB.id)).returning())).toEqual([]);
    expect(await siteDb(a.id, (tx) => tx.delete(schema.groups).where(eq(schema.groups.id, groupB.id)).returning())).toEqual([]);

    const [page] = await platformDb().select().from(schema.chairPages).where(eq(schema.chairPages.id, pageB.id));
    const [group] = await platformDb().select().from(schema.groups).where(eq(schema.groups.id, groupB.id));
    expect(page.tagline).toBeNull();
    expect(group.internalName).toBe("Group");
  });

  it("is refused when it tries to write a page or group into another site", async () => {
    const { a, b, bob } = await twoSites();
    await expect(
      siteDb(a.id, (tx) => tx.insert(schema.groups).values({ siteId: b.id, internalName: "Planted", programId: "ce" })),
    ).rejects.toThrow();
    const { groupB } = await platformDb()
      .select()
      .from(schema.groups)
      .where(eq(schema.groups.siteId, b.id))
      .then((rows) => ({ groupB: rows[0] }));
    await expect(siteDb(a.id, (tx) => tx.insert(schema.groupChairs).values({ siteId: b.id, groupId: groupB.id, memberId: bob.member.id }))).rejects.toThrow();
    await expect(siteDb(a.id, (tx) => tx.update(schema.groups).set({ siteId: b.id }))).rejects.toThrow();
    await expect(siteDb(a.id, (tx) => tx.update(schema.chairPages).set({ siteId: b.id }))).rejects.toThrow();
    await expect(
      siteDb(a.id, (tx) => tx.insert(schema.chairPages).values({ siteId: b.id, memberId: bob.member.id, slug: "planted" })),
    ).rejects.toThrow();
  });

  it("keeps the database's own rules: one page per chair, one name per site, a valid name, one type per group", async () => {
    const { a, ann } = await twoSites();
    const co = await makeMember(a.id, "co_chair");
    const db = platformDb();
    await expect(db.insert(schema.chairPages).values({ siteId: a.id, memberId: ann.member.id, slug: "second" })).rejects.toThrow();
    await expect(db.insert(schema.chairPages).values({ siteId: a.id, memberId: co.member.id, slug: "ann-lee" })).rejects.toThrow();
    await expect(db.insert(schema.chairPages).values({ siteId: a.id, memberId: co.member.id, slug: "Not Valid" })).rejects.toThrow();
    await expect(db.insert(schema.groups).values({ siteId: a.id, internalName: "Both", programId: "ce", customType: "Also" })).rejects.toThrow();
    await expect(db.insert(schema.groups).values({ siteId: a.id, internalName: "Neither" })).rejects.toThrow();
  });
});
