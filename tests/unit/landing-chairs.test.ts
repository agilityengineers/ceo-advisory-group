import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { addFeed, publish as publishFront } from "@/features/front-page/edit";
import { PUBLIC_LINKS } from "@/features/front-page/view";
import { connectAiKey } from "@/features/landing-pages/keys";
import {
  arrangeChairs,
  chairKey,
  draftProblems,
  editSchema,
  initials,
  readDoc,
  type EditInput,
  type GenerateInput,
  type LandingDoc,
} from "@/features/landing-pages/rules";
import {
  checkOwnFeed,
  generateLandingPage,
  LandingError,
  loadLandingPage,
  loadPublicLanding,
  ownFeedUrls,
  publishLandingPage,
  saveLandingPage,
} from "@/features/landing-pages/store";
import { landingStructuredData } from "@/features/landing-pages/structured-data";
import { loadLandingView } from "@/features/landing-pages/view";
import { makeSiteContext } from "@/server/auth/guards";
import { ensureReferenceData } from "@/server/bootstrap";
import { platformDb, schema, siteDb } from "@/server/db/client";
import { getSiteFeatures } from "@/server/features";
import { fakeSetFeed, fakeWorld, resetFakeWorld } from "@/server/services/fake-world";
import { findSiteBySlug } from "@/server/tenancy/sites";
import { makeGroup, makeMember, makeSite, resetDatabase, switchOn } from "./helpers";

/**
 * The chairs a landing page shows, and the articles at the bottom of it.
 *
 * A page keeps only which chairs it shows, who comes first and how two
 * are shown: names, photos, bios and links are read from the chairs'
 * profiles as the page is read. The articles start switched off, and a
 * feed address somebody typed is tried before it is kept.
 */

const generateInput = (changes: Partial<GenerateInput> = {}): GenerateInput => ({
  industry: "Manufacturing",
  programId: "ce",
  area: "North Atlanta",
  revenue: "$5M to $20M",
  employees: "Any size",
  angle: "",
  meetingMode: "none",
  meetingId: "",
  provider: "anthropic",
  answers: [],
  ...changes,
});

function edit(doc: LandingDoc, changes: { chairs?: Partial<LandingDoc["chairs"]>; articles?: Partial<LandingDoc["articles"]>; sections?: Partial<LandingDoc["sections"]> } = {}): EditInput {
  return editSchema.parse({
    slug: doc.slug,
    meeting: doc.meeting,
    sections: { ...doc.sections, ...changes.sections },
    memberVideos: doc.memberVideos,
    copy: doc.copy,
    chairs: { ...doc.chairs, ...changes.chairs },
    articles: { ...doc.articles, ...changes.articles },
  });
}

const feedXml = (title: string, posts: [string, string][]) =>
  `<rss version="2.0"><channel><title>${title}</title>${posts
    .map(
      ([name, date]) =>
        `<item><title>${name}</title><link>https://news.example.com/${encodeURIComponent(name)}</link><pubDate>${date}</pubDate><description>About ${name}.</description></item>`,
    )
    .join("")}</channel></rss>`;

/** A site with a chair, Ann, and (unless told otherwise) a co-chair, Ben, shown together. */
async function world(options: { coChair?: boolean } = {}) {
  await makeSite("alpha");
  const site = (await findSiteBySlug("alpha"))!;
  await switchOn(site.id, "ai_landing_pages");
  const ann = await makeMember(site.id, "chair", "ann@alpha.test");
  const profile = (memberId: string, firstName: string, lastName: string, more: Record<string, string> = {}) =>
    siteDb(site.id, (tx) => tx.insert(schema.chairProfiles).values({ siteId: site.id, memberId, firstName, lastName, cityState: "Alpharetta, GA", ...more }));
  await profile(ann.member.id, "Ann", "Chair", { shortBio: "Ann has led companies for twenty years.", phone: "(404) 555-0101", linkedinUrl: "https://www.linkedin.com/in/ann-chair-example" });
  await siteDb(site.id, (tx) => tx.insert(schema.chairPages).values({ siteId: site.id, memberId: ann.member.id, mode: "own", slug: "ann-chair" }));

  const addCoChair = async () => {
    const ben = await makeMember(site.id, "co_chair", "ben@alpha.test");
    await profile(ben.member.id, "Ben", "Cochair", { shortBio: "Ben built and sold two firms.", phone: "(404) 555-0202", vistageUrl: "https://vistage.com/chairs/ben.cochair" });
    await siteDb(site.id, (tx) => tx.insert(schema.chairPages).values({ siteId: site.id, memberId: ben.member.id, mode: "vistage", slug: "ben-cochair" }));
    await platformDb().update(schema.sites).set({ chairsMode: "co" }).where(eq(schema.sites.id, site.id));
    return ben;
  };
  const ben = options.coChair === false ? null : await addCoChair();

  const features = () => getSiteFeatures(site.id);
  const context = async () =>
    makeSiteContext(
      { userId: ann.user.id, email: ann.user.email, name: ann.user.email, isSuperAdmin: false, memberships: [{ memberId: ann.member.id, siteId: site.id, siteSlug: site.slug, siteName: site.name, role: "chair", capabilities: null }] },
      (await findSiteBySlug("alpha"))!,
      await features(),
    )!;
  await connectAiKey(await context(), "anthropic", "sk-ant-test-key-for-landing-pages-K9x2");
  const id = await generateLandingPage(await context(), generateInput());
  const draftOf = async () => (await loadLandingPage(site.id, id))!.draft;
  const save = async (values: EditInput) => saveLandingPage({ siteId: site.id, id, values, actorUserId: ann.user.id });
  const publish = () => publishLandingPage({ siteId: site.id, id, actorUserId: ann.user.id });
  const view = async () => (await loadLandingView((await findSiteBySlug("alpha"))!, await features(), (await loadPublicLanding(site.id, "manufacturing-north-atlanta"))!, PUBLIC_LINKS))!;
  const names = (chairs: { name: string }[]) => chairs.map((chair) => chair.name);
  const editor = { siteId: site.id, userId: ann.user.id, coChairsOn: true, landingPagesOn: true };
  return { site, ann, ben, addCoChair, id, draftOf, save, publish, view, names, editor };
}

beforeEach(async () => {
  await resetDatabase();
  await ensureReferenceData();
  resetFakeWorld();
});

/* ------------------------------------------------------------------ the rules on their own */

describe("the chair and articles choices, on their own", () => {
  const ann = { memberId: "a", name: "Ann Chair" };
  const ben = { memberId: "b", name: "Ben Cochair" };
  const cy = { name: "Cy Invited" };

  it("puts the chairs in the page's order, and leaves out the ones it hides", () => {
    expect(arrangeChairs([ann, ben], { order: [], hidden: [] })).toEqual({ all: [ann, ben], shown: [ann, ben] });
    // "Switch positions".
    expect(arrangeChairs([ann, ben], { order: ["b", "a"], hidden: [] }).shown).toEqual([ben, ann]);
    expect(arrangeChairs([ann, ben], { order: ["b"], hidden: [] }).shown).toEqual([ben, ann]);
    // Hidden from the chair section, still a host: the order holds everyone.
    expect(arrangeChairs([ann, ben], { order: ["b", "a"], hidden: ["b"] })).toEqual({ all: [ben, ann], shown: [ann] });
    expect(arrangeChairs([ann, ben], { order: [], hidden: ["a", "b"] }).shown).toEqual([]);
    // Someone the page has never heard of follows, in the site's order; a key for nobody is ignored.
    expect(arrangeChairs([ann, ben, cy], { order: ["gone", "b"], hidden: ["nobody"] }).shown).toEqual([ben, ann, cy]);
    expect(chairKey(ann)).toBe("a");
    expect(chairKey(cy)).toBe("name:Cy Invited");
    expect(arrangeChairs([ann, cy], { order: ["name:Cy Invited"], hidden: [] }).shown).toEqual([cy, ann]);
  });

  it("makes initials for a chair with no photo", () => {
    expect(initials("Nina Chair")).toBe("NC");
    expect(initials("  mary   anne  van der berg ")).toBe("MB");
    expect(initials("Cher")).toBe("C");
    expect(initials("")).toBe("");
  });

  it("reads a page made before these choices existed as it was: a card each, no articles", () => {
    const old = readDoc({ slug: "makers", copy: { headline: "A headline" } });
    expect(old.chairs).toEqual({ order: [], hidden: [], look: "side" });
    expect(old.articles).toEqual({ on: false, source: "front", url: "" });

    const odd = readDoc({ chairs: { order: ["a", "a", 7, "", "b"], hidden: "everyone", look: "stacked" }, articles: { on: "yes", source: "elsewhere", url: "  https://blog.example.com/feed  " } });
    expect(odd.chairs).toEqual({ order: ["a", "b"], hidden: [], look: "side" });
    expect(odd.articles).toEqual({ on: false, source: "front", url: "https://blog.example.com/feed" });
  });

  it("asks for a feed address when the page's own feed is chosen and switched on", () => {
    const doc = readDoc({ slug: "makers", articles: { on: true, source: "own", url: "" } });
    expect(draftProblems(doc)["articles.url"]).toBe("Enter the address of an RSS feed, or choose the feed on your front page.");
    expect(draftProblems(readDoc({ slug: "makers", articles: { on: false, source: "own", url: "" } }))["articles.url"]).toBeUndefined();
    expect(draftProblems(readDoc({ slug: "makers", articles: { on: true, source: "front", url: "" } }))["articles.url"]).toBeUndefined();
    expect(editSchema.safeParse({ ...edit(doc), chairs: { order: [], hidden: [], look: "stacked" } }).success).toBe(false);
    expect(editSchema.safeParse({ ...edit(doc), articles: { on: true, source: "somewhere", url: "" } }).success).toBe(false);
  });
});

/* ------------------------------------------------------------------ the chairs a page shows */

describe("the chairs on a page", () => {
  it("shows two co-chairs together to start with, each leading to their own page", async () => {
    const w = await world();
    expect((await w.draftOf()).chairs).toEqual({ order: [], hidden: [], look: "together" });
    await w.publish();
    const page = await w.view();
    expect(page.look).toBe("together");
    expect(w.names(page.chairs)).toEqual(["Ann Chair", "Ben Cochair"]);
    expect(w.names(page.hosts)).toEqual(["Ann Chair", "Ben Cochair"]);
    // Ann chose a page on the site; Ben chose his page on vistage.com, which opens in a new tab.
    expect(page.chairs.map((chair) => chair.about)).toEqual([
      { href: "/chair/ann-chair", external: false },
      { href: "https://vistage.com/chairs/ben.cochair", external: true },
    ]);
    // With Chair page switched off there is nowhere to lead, and the names are plain.
    await switchOn(w.site.id, "chair_page", false);
    expect((await w.view()).chairs.map((chair) => chair.about)).toEqual([null, null]);
  });

  it("switches positions, hides a chair and changes the look, each only once the page is published", async () => {
    const w = await world();
    await w.publish();
    const [annKey, benKey] = [w.ann.member.id, w.ben!.member.id];

    // Switch positions: saved to the draft, so visitors still see the page as it was.
    await w.save(edit(await w.draftOf(), { chairs: { order: [benKey, annKey], look: "side" } }));
    expect(w.names((await w.view()).chairs)).toEqual(["Ann Chair", "Ben Cochair"]);
    expect((await w.view()).look).toBe("together");
    await w.publish();
    let page = await w.view();
    expect(w.names(page.chairs)).toEqual(["Ben Cochair", "Ann Chair"]);
    expect(page.look).toBe("side");
    // Whoever comes first is named first and their phone number leads.
    expect(w.names(page.hosts)).toEqual(["Ben Cochair", "Ann Chair"]);
    expect(page.hosts.find((chair) => chair.phone)?.phone).toBe("(404) 555-0202");
    const provider = (data: Record<string, unknown>) => ((data["@graph"] as Record<string, unknown>[])[1].provider as { name: string }[]).map((who) => who.name);
    expect(provider(landingStructuredData(page, "https://alpha.platform.test"))).toEqual(["Ben Cochair", "Ann Chair"]);

    // One chair left off this page: the other stands alone, and both are still who an interview is with.
    await w.save(edit(await w.draftOf(), { chairs: { hidden: [benKey] } }));
    await w.publish();
    page = await w.view();
    expect(w.names(page.chairs)).toEqual(["Ann Chair"]);
    expect(w.names(page.hosts)).toEqual(["Ben Cochair", "Ann Chair"]);
    expect(provider(landingStructuredData(page, "https://alpha.platform.test"))).toEqual(["Ann Chair"]);

    // Nobody showing: the section has nobody to show.
    await w.save(edit(await w.draftOf(), { chairs: { hidden: [benKey, annKey] } }));
    await w.publish();
    expect((await w.view()).chairs).toEqual([]);
  });

  it("reads names, bios and photos from the profiles each time, and shows a co-chair who joins later", async () => {
    const w = await world({ coChair: false });
    await w.save(edit(await w.draftOf(), { chairs: { order: [w.ann.member.id] } }));
    await w.publish();
    expect(w.names((await w.view()).chairs)).toEqual(["Ann Chair"]);

    // A profile changes: the page shows it at once, with nothing published.
    await siteDb(w.site.id, (tx) => tx.update(schema.chairProfiles).set({ lastName: "Chair-Lee", shortBio: "A new bio." }).where(eq(schema.chairProfiles.memberId, w.ann.member.id)));
    expect((await w.view()).chairs[0]).toMatchObject({ name: "Ann Chair-Lee", bio: "A new bio.", city: "Alpharetta, GA" });

    // A co-chair joins. The page's group leads it: with no group yet, every chair of the site, after the chair the page already knew.
    // The front page's Single chair / Co-chairs setting plays no part.
    const ben = await w.addCoChair();
    expect(w.names((await w.view()).chairs)).toEqual(["Ann Chair-Lee", "Ben Cochair"]);
    // The page's group is led by Ann alone: Ben is not on the page.
    const group = await makeGroup(w.site.id, { programId: "ce", internalName: "CE 7120", chairIds: [w.ann.member.id] });
    expect(w.names((await w.view()).chairs)).toEqual(["Ann Chair-Lee"]);
    await platformDb().insert(schema.groupChairs).values({ siteId: w.site.id, groupId: group.id, memberId: ben.member.id });
    expect(w.names((await w.view()).chairs)).toEqual(["Ann Chair-Lee", "Ben Cochair"]);
    // With Co-chairs switched off for the site, no co-chair shows anywhere.
    await switchOn(w.site.id, "co_chairs", false);
    expect(w.names((await w.view()).chairs)).toEqual(["Ann Chair-Lee"]);
  });
});

/* ------------------------------------------------------------------ the articles at the bottom */

describe("the articles at the bottom of a page", () => {
  const FRONT = "https://news.example.com/feed.xml";
  const OWN = "https://blog.example.com/rss.xml";
  const frontFeed = () =>
    fakeSetFeed(
      FRONT,
      feedXml("Example News", [
        ["Oldest", "Mon, 02 Nov 2026 10:00:00 GMT"],
        ["Newest", "Thu, 05 Nov 2026 10:00:00 GMT"],
        ["<b>Bold</b> & plain", "Wed, 04 Nov 2026 10:00:00 GMT"],
        ["Middle", "Tue, 03 Nov 2026 10:00:00 GMT"],
      ]),
    );
  const feedReads = () => fakeWorld().calls.filter((call) => call.startsWith("feed.read"));

  it("starts switched off, and then asks no feed at all", async () => {
    const w = await world();
    frontFeed();
    await addFeed(w.editor, FRONT);
    await publishFront(w.editor);
    fakeWorld().calls.length = 0;
    expect((await w.draftOf()).articles).toEqual({ on: false, source: "front", url: "" });
    await w.publish();
    const page = await w.view();
    expect(page.articles).toEqual([]);
    expect(page.staleFeeds).toEqual([]);
    expect(feedReads()).toEqual([]);
  });

  it("shows the three latest posts from the front page's feed, as plain text", async () => {
    const w = await world();
    frontFeed();
    await addFeed(w.editor, FRONT);
    await w.save(edit(await w.draftOf(), { articles: { on: true } }));
    await w.publish();
    // The feed is on the front page's draft only: visitors see nothing of it until the front page is published.
    expect((await w.view()).articles).toEqual([]);
    await publishFront(w.editor);
    const posts = (await w.view()).articles;
    expect(posts.map((post) => post.title)).toEqual(["Newest", "Bold & plain", "Middle"]);
    expect(posts[0]).toMatchObject({ link: "https://news.example.com/Newest", date: "2026-11-05", excerpt: "About Newest." });
    expect(JSON.stringify(posts)).not.toContain("<b>");
  });

  it("tries a feed address somebody typed before it is kept, and reads the page's own feed instead of the front page's", async () => {
    const w = await world();
    frontFeed();
    await addFeed(w.editor, FRONT);
    await publishFront(w.editor);
    fakeSetFeed(OWN, feedXml("The Blog", [["Blog post", "Fri, 06 Nov 2026 10:00:00 GMT"]]));
    fakeSetFeed("https://blog.example.com/", `<html><head><link rel="alternate" type="application/rss+xml" href="/rss.xml"></head><body>Blog</body></html>`);
    const refusal = (work: Promise<unknown>) => work.then(() => null, (error: unknown) => (error instanceof LandingError ? error.errors["articles.url"] : `not a LandingError: ${String(error)}`));
    const choice = (url: string) => ({ on: true, source: "own" as const, url });

    expect(await refusal(checkOwnFeed(w.site.id, w.id, choice("http://blog.example.com/rss.xml")))).toBe("The link must start with https://");
    expect(await refusal(checkOwnFeed(w.site.id, w.id, choice("https://10.0.0.5/feed.xml")))).toMatch(/cannot be used/);
    expect(await refusal(checkOwnFeed(w.site.id, w.id, choice("https://localhost/feed.xml")))).toMatch(/cannot be used/);
    expect(await refusal(checkOwnFeed(w.site.id, w.id, choice("https://blog.example.com/missing.xml")))).toMatch(/could not find/);

    // The address without its https is completed; a blog's own address becomes the feed it names.
    expect(await checkOwnFeed(w.site.id, w.id, choice("blog.example.com/rss.xml"))).toEqual(choice(OWN));
    expect(await checkOwnFeed(w.site.id, w.id, choice("https://blog.example.com/"))).toEqual(choice(OWN));
    // The front page's feed is not the page's to check, and nothing is asked with no address.
    fakeWorld().calls.length = 0;
    expect(await checkOwnFeed(w.site.id, w.id, { on: true, source: "front", url: "anything" })).toEqual({ on: true, source: "front", url: "anything" });
    expect(await checkOwnFeed(w.site.id, w.id, choice(""))).toEqual(choice(""));
    expect(feedReads()).toEqual([]);

    await w.save(edit(await w.draftOf(), { articles: choice(OWN) }));
    // An address already kept with the page is not asked again.
    fakeWorld().calls.length = 0;
    expect(await checkOwnFeed(w.site.id, w.id, choice(OWN))).toEqual(choice(OWN));
    expect(feedReads()).toEqual([]);

    await w.publish();
    expect((await w.view()).articles.map((post) => post.title)).toEqual(["Blog post"]);
    expect(await ownFeedUrls(w.site.id)).toEqual([OWN]);

    // Publishing the front page clears what was kept for feeds nobody uses, and this one is in use.
    await publishFront(w.editor);
    fakeWorld().calls.length = 0;
    expect((await w.view()).articles.map((post) => post.title)).toEqual(["Blog post"]);
    expect(feedReads()).toEqual([]);

    // Switched on with the page's own feed and no address: the page is not saved.
    const blank = await w.save(edit(await w.draftOf(), { articles: choice("") })).then(() => null, (error: unknown) => (error instanceof LandingError ? error.errors : null));
    expect(blank).toEqual({ "articles.url": "Enter the address of an RSS feed, or choose the feed on your front page." });
  });

  it("shows nothing when the chosen feed has nothing to show", async () => {
    const w = await world();
    // The front page has no feed at all.
    await w.save(edit(await w.draftOf(), { articles: { on: true, source: "front" } }));
    await w.publish();
    expect((await w.view()).articles).toEqual([]);
  });
});
