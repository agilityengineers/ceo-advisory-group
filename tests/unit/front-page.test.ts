import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { FEED_FRESH_MS, FEED_RETRY_MS, loadArticles, refreshFeed } from "@/features/front-page/articles";
import { loadPublicChairs, telHref } from "@/features/front-page/chairs";
import { addFeed, addVideo, applyChange, changeFrontPage, changeSchema, FrontPageError, publish, uploadPicture } from "@/features/front-page/edit";
import { defaultSettings, FIRST_SITE_CHAIR, firstSiteSettings } from "@/features/front-page/settings";
import { loadFrontPage } from "@/features/front-page/store";
import { loadFrontPageView, PUBLIC_LINKS } from "@/features/front-page/view";
import { claimInvitations } from "@/server/auth/viewer";
import { ensureFirstSite } from "@/server/bootstrap";
import { platformDb, schema, siteDb } from "@/server/db/client";
import { UploadError } from "@/server/files";
import { fakeSetFeed, fakeWorld, resetFakeWorld } from "@/server/services/fake-world";
import type { FeedAnswer, FeedSource } from "@/server/services/feeds";
import { makeMember, makeSite, makeUser, resetDatabase, switchOn } from "./helpers";

const png = (name = "logo.png", bytes = 64) =>
  new File([Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(bytes)])], name, {
    type: "image/png",
  });

const feedXml = (title: string, posts: [string, string][]) =>
  `<rss version="2.0"><channel><title>${title}</title>${posts
    .map(
      ([name, date]) =>
        `<item><title>${name}</title><link>https://news.example.com/${encodeURIComponent(name)}</link><pubDate>${date}</pubDate><description>About ${name}.</description></item>`,
    )
    .join("")}</channel></rss>`;

/** A feed that answers from a list, and counts how often it was asked. */
function scriptedFeed(answers: FeedAnswer[]): FeedSource & { asked: number } {
  const source = {
    asked: 0,
    async read() {
      const answer = answers[Math.min(source.asked, answers.length - 1)];
      source.asked += 1;
      return answer;
    },
  };
  return source;
}

async function editorFor(siteId: string, coChairsOn = true) {
  const { user } = await makeMember(siteId, "chair");
  return { siteId, userId: user.id, coChairsOn, landingPagesOn: true };
}

describe("draft and published", () => {
  beforeEach(async () => {
    await resetDatabase();
    resetFakeWorld();
  });

  it("gives a site its starting front page the first time it is read", async () => {
    const site = await makeSite("alpha");
    const frontPage = await loadFrontPage(site.id);
    expect(frontPage.draft).toEqual(defaultSettings());
    expect(frontPage.published).toEqual(defaultSettings());
    expect(frontPage.hasChanges).toBe(false);
    // Reading again changes nothing.
    await loadFrontPage(site.id);
    expect(await platformDb().select().from(schema.siteFrontPages)).toHaveLength(1);
  });

  it("keeps the chairs setting a site already had", async () => {
    const site = await makeSite("alpha");
    await platformDb().update(schema.sites).set({ chairsMode: "co" }).where(eq(schema.sites.id, site.id));
    expect((await loadFrontPage(site.id)).published.chairsMode).toBe("co");
  });

  it("puts every change in the draft and leaves what visitors see alone", async () => {
    const site = await makeSite("alpha");
    const editor = await editorFor(site.id);

    await changeFrontPage(editor, { kind: "template", value: "midnight" });
    await changeFrontPage(editor, { kind: "section", id: "platform", on: false });
    await changeFrontPage(editor, { kind: "columns", value: 2 });
    const changed = await changeFrontPage(editor, { kind: "footer", businessLine: "  an  Example Brand ", address: "1 Main St" });

    expect(changed.hasChanges).toBe(true);
    expect(changed.draft).toMatchObject({
      template: "midnight",
      articles: { columns: 2 },
      footer: { businessLine: "an Example Brand", address: "1 Main St" },
    });
    expect(changed.draft.sections.find((s) => s.id === "platform")?.on).toBe(false);
    expect(changed.published).toEqual(defaultSettings());

    // The public page is built from the published copy only.
    const { view } = await loadFrontPageView(site, "published", PUBLIC_LINKS);
    expect(view.template).toBe("classic");
    expect(view.sections).toContain("platform");
    const draft = await loadFrontPageView(site, "draft", PUBLIC_LINKS);
    expect(draft.view.template).toBe("midnight");
    expect(draft.view.sections).not.toContain("platform");
  });

  it("publishes the draft in one step, and records who did it", async () => {
    const site = await makeSite("alpha");
    const editor = await editorFor(site.id);
    await changeFrontPage(editor, { kind: "template", value: "modern" });
    await changeFrontPage(editor, { kind: "chairs", value: "co" });

    const published = await publish(editor);
    expect(published.hasChanges).toBe(false);
    expect(published.published).toMatchObject({ template: "modern", chairsMode: "co" });
    expect(published.publishedAt).toBeInstanceOf(Date);

    // Other screens read the chairs setting from the site itself.
    const [stored] = await platformDb().select().from(schema.sites).where(eq(schema.sites.id, site.id));
    expect(stored.chairsMode).toBe("co");
    const [row] = await platformDb().select().from(schema.siteFrontPages);
    expect(row.publishedByUserId).toBe(editor.userId);
    const audit = await platformDb().select().from(schema.auditLog).where(eq(schema.auditLog.action, "front_page.published"));
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ siteId: site.id, actorUserId: editor.userId });

    // A later change is a draft again.
    const again = await changeFrontPage(editor, { kind: "template", value: "classic" });
    expect(again.hasChanges).toBe(true);
    expect(again.published.template).toBe("modern");
  });

  it("applies each kind of change, and refuses the ones that break a rule", async () => {
    const start = defaultSettings();
    const on = { coChairsOn: true, landingPagesOn: true };

    const order = ["closing", "articles", "meeting", "banner", "testimonials", "platform", "cochairs", "vistage"] as const;
    const reordered = applyChange({ ...start, sections: start.sections.map((s) => ({ ...s, on: s.id !== "banner" })) }, { kind: "order", ids: [...order] }, on);
    expect(reordered.sections.map((s) => s.id)).toEqual([...order]);
    // Moving a section keeps whether it shows.
    expect(reordered.sections.find((s) => s.id === "banner")?.on).toBe(false);
    expect(() => applyChange(start, { kind: "order", ids: ["closing", "closing", "meeting", "banner", "testimonials", "platform", "cochairs", "vistage"] }, on)).toThrow(
      FrontPageError,
    );

    expect(() => applyChange(start, { kind: "chairs", value: "co" }, { coChairsOn: false, landingPagesOn: true })).toThrow(/not switched on/);
    expect(applyChange(start, { kind: "chairs", value: "co" }, on).chairsMode).toBe("co");

    const firstVideo = start.videos[0];
    expect(applyChange(start, { kind: "videoPlacement", id: firstVideo.id, placement: "hero" }, on).videos[0].placement).toBe("hero");
    expect(applyChange(start, { kind: "videoRemove", id: firstVideo.id }, on).videos).toHaveLength(start.videos.length - 1);

    // Member testimonials shows three videos until the chair asks for six.
    expect(start.testimonials.count).toBe(3);
    expect(applyChange(start, { kind: "testimonialCount", value: 6 }, on).testimonials.count).toBe(6);
    expect(changeSchema.safeParse({ kind: "testimonialCount", value: 4 }).success).toBe(false);
    // A video can be kept for landing pages only where the site has landing pages.
    expect(applyChange(start, { kind: "videoPlacement", id: firstVideo.id, placement: "landing" }, on).videos[0].placement).toBe("landing");
    expect(() => applyChange(start, { kind: "videoPlacement", id: firstVideo.id, placement: "landing" }, { coChairsOn: true, landingPagesOn: false })).toThrow(
      /Landing pages are not switched on/,
    );

    expect(applyChange(start, { kind: "bannerLink", value: "example.com/offer" }, on).banner.link).toBe("https://example.com/offer");
    expect(applyChange(start, { kind: "bannerLink", value: "" }, on).banner.link).toBe("");
    for (const bad of ["javascript:alert(1)", "not a link", "ftp://example.com/x"]) {
      expect(() => applyChange(start, { kind: "bannerLink", value: bad }, on), bad).toThrow(FrontPageError);
    }

    const removed = applyChange(start, { kind: "bannerRemove" }, on);
    expect(removed.banner.image).toBe("");
    expect(applyChange(removed, { kind: "bannerDefault" }, on).banner.image).toBe("/front-page/promo-banner.jpg");
    expect(applyChange(start, { kind: "legal", page: "terms", text: " Line one\r\n\r\nLine two " }, on).legal.terms).toBe("Line one\n\nLine two");
    expect(applyChange(start, { kind: "logoBackground", value: "white" }, on).logo.background).toBe("white");
  });

  it("stores an uploaded logo or banner and points the draft at it", async () => {
    const site = await makeSite("alpha");
    const editor = await editorFor(site.id);

    const withLogo = await uploadPicture(editor, "logo", png("My Logo.png"));
    expect(withLogo.draft.logo.src).toMatch(/^\/files\/[0-9a-f-]{36}\/My-Logo\.png$/);
    expect(withLogo.published.logo.src).toBe("/brand/cag-logo.png");

    const withBanner = await uploadPicture(editor, "banner", png("ad.png"));
    expect(withBanner.draft.banner.image).toMatch(/^\/files\/[0-9a-f-]{36}\/ad\.png$/);

    const files = await platformDb().select().from(schema.files);
    expect(files.map((f) => f.purpose).sort()).toEqual(["banner", "logo"]);
    expect(files.every((f) => f.siteId === site.id && f.visibility === "public")).toBe(true);

    // The logo rule: PNG only, up to 1 MB.
    await expect(uploadPicture(editor, "logo", png("big.png", 1024 * 1024 + 1))).rejects.toThrow(UploadError);
    const jpeg = new File([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0])], "logo.jpg", { type: "image/jpeg" });
    await expect(uploadPicture(editor, "logo", jpeg)).rejects.toThrow(/PNG/);
    // A refused file changes nothing.
    expect((await loadFrontPage(site.id)).draft.logo.src).toBe(withLogo.draft.logo.src);
  });

  it("goes back to the default logo", async () => {
    const site = await makeSite("alpha");
    const editor = await editorFor(site.id);
    await uploadPicture(editor, "logo", png());
    const back = await changeFrontPage(editor, { kind: "logoDefault" });
    expect(back.draft.logo.src).toBe("/brand/cag-logo.png");
  });
});

describe("videos", () => {
  beforeEach(async () => {
    await resetDatabase();
    resetFakeWorld();
  });

  it("adds a video by link, with its title, channel and a copy of its picture", async () => {
    const site = await makeSite("alpha");
    const editor = await editorFor(site.id);
    const before = (await loadFrontPage(site.id)).draft.videos.length;

    const added = await addVideo(editor, "https://youtu.be/abcDEF12345");
    const video = added.draft.videos.at(-1)!;
    expect(added.draft.videos).toHaveLength(before + 1);
    expect(video).toMatchObject({
      provider: "youtube",
      videoId: "abcDEF12345",
      title: "Sample YouTube video abcDEF12345",
      channel: "Sample Channel",
      placement: "testimonials",
    });
    // The picture is kept on the platform, never linked from the video site.
    expect(video.thumbnail).toMatch(/^\/files\/[0-9a-f-]{36}\/video-abcDEF12345\.png$/);
    const [file] = await platformDb().select().from(schema.files).where(eq(schema.files.purpose, "video_thumbnail"));
    expect(file.siteId).toBe(site.id);
    // It is a draft change: visitors do not see it yet.
    expect(added.published.videos).toHaveLength(before);
  });

  it("adds a Vimeo video from its embed code, and a video with no picture", async () => {
    const site = await makeSite("alpha");
    const editor = await editorFor(site.id);
    const code = '<iframe src="https://player.vimeo.com/video/99900001?h=abc123def4" width="640" height="360"></iframe>';
    const added = await addVideo(editor, code);
    // In the pretend world a Vimeo id starting 999 has no picture.
    expect(added.draft.videos.at(-1)).toMatchObject({ provider: "vimeo", videoId: "99900001", hash: "abc123def4", thumbnail: "" });

    // A video the site knows nothing about is still added, under a plain name.
    const unknown = await addVideo(editor, "https://vimeo.com/40400001");
    expect(unknown.draft.videos.at(-1)).toMatchObject({ title: "Vimeo video", channel: "", thumbnail: "" });
  });

  it("refuses anything that is not a YouTube or Vimeo video, and the same video twice", async () => {
    const site = await makeSite("alpha");
    const editor = await editorFor(site.id);
    for (const bad of ["https://example.com/video.mp4", "<script>alert(1)</script>", "javascript:alert(1)", ""]) {
      await expect(addVideo(editor, bad), bad).rejects.toThrow(/not a YouTube or Vimeo link/);
    }
    expect(fakeWorld().calls.filter((call) => call.startsWith("video."))).toEqual([]);

    await addVideo(editor, "https://youtu.be/abcDEF12345");
    await expect(addVideo(editor, "https://www.youtube.com/watch?v=abcDEF12345")).rejects.toThrow(/already in your list/);
  });
});

describe("articles from feeds", () => {
  beforeEach(async () => {
    await resetDatabase();
    resetFakeWorld();
  });

  const URL_A = "https://news.example.com/feed.xml";
  const good = (posts: [string, string][]): FeedAnswer => ({ ok: true, body: feedXml("Example News", posts) });

  it("reads a feed the first time it is needed, then shows what it kept", async () => {
    const site = await makeSite("alpha");
    const source = scriptedFeed([good([["One", "Wed, 04 Nov 2026 10:00:00 GMT"], ["Two", "Sat, 31 Oct 2026 10:00:00 GMT"]])]);
    const now = new Date("2026-12-01T12:00:00Z");

    const first = await loadArticles(site.id, [{ url: URL_A }], 6, { source, now });
    expect(first.articles.map((a) => a.title)).toEqual(["One", "Two"]);
    expect(first.stale).toEqual([]);
    expect(source.asked).toBe(1);

    // Twenty minutes later it is still fresh: the feed is not asked again.
    const later = await loadArticles(site.id, [{ url: URL_A }], 6, { source, now: new Date(now.getTime() + 20 * 60 * 1000) });
    expect(later.articles).toHaveLength(2);
    expect(later.stale).toEqual([]);
    expect(source.asked).toBe(1);
  });

  it("hands back a stale feed to be refreshed, to one reader only, and still shows what it has", async () => {
    const site = await makeSite("alpha");
    const source = scriptedFeed([good([["Old", "Wed, 04 Nov 2026 10:00:00 GMT"]]), good([["New", "Thu, 05 Nov 2026 10:00:00 GMT"]])]);
    const start = new Date("2026-12-01T12:00:00Z");
    await loadArticles(site.id, [{ url: URL_A }], 6, { source, now: start });

    const stale = new Date(start.getTime() + FEED_FRESH_MS + 1000);
    const reader = await loadArticles(site.id, [{ url: URL_A }], 6, { source, now: stale });
    expect(reader.articles.map((a) => a.title)).toEqual(["Old"]);
    expect(reader.stale).toEqual([URL_A]);
    // A second reader a moment later is not asked to refresh it too.
    const second = await loadArticles(site.id, [{ url: URL_A }], 6, { source, now: new Date(stale.getTime() + 500) });
    expect(second.stale).toEqual([]);
    expect(source.asked).toBe(1);

    await refreshFeed(site.id, URL_A, source, stale);
    const after = await loadArticles(site.id, [{ url: URL_A }], 6, { source, now: new Date(stale.getTime() + 1000) });
    expect(after.articles.map((a) => a.title)).toEqual(["New"]);
  });

  it("keeps the articles it has when a feed stops answering, and tries again sooner", async () => {
    const site = await makeSite("alpha");
    const source = scriptedFeed([good([["Kept", "Wed, 04 Nov 2026 10:00:00 GMT"]]), { ok: false, reason: "timeout" }]);
    const start = new Date("2026-12-01T12:00:00Z");
    await loadArticles(site.id, [{ url: URL_A }], 6, { source, now: start });

    const failed = await refreshFeed(site.id, URL_A, source, start);
    expect(failed).toEqual({ ok: false, message: "That address took too long to answer. Try again in a moment." });
    const [row] = await platformDb().select().from(schema.siteFeedCache);
    expect(row).toMatchObject({ status: "failed", error: "That address took too long to answer. Try again in a moment." });
    expect(row.items.map((item) => item.title)).toEqual(["Kept"]);

    const soon = await loadArticles(site.id, [{ url: URL_A }], 6, { source, now: new Date(start.getTime() + FEED_RETRY_MS - 1000) });
    expect(soon.articles.map((a) => a.title)).toEqual(["Kept"]);
    expect(soon.stale).toEqual([]);
    const retry = await loadArticles(site.id, [{ url: URL_A }], 6, { source, now: new Date(start.getTime() + FEED_RETRY_MS + 1000) });
    expect(retry.stale).toEqual([URL_A]);
  });

  it("shows nothing, and does not fail, for an address that is not a feed", async () => {
    const site = await makeSite("alpha");
    const source = scriptedFeed([{ ok: true, body: "<html><body>A page</body></html>" }]);
    const loaded = await loadArticles(site.id, [{ url: URL_A }], 6, { source });
    expect(loaded.articles).toEqual([]);
    const [row] = await platformDb().select().from(schema.siteFeedCache);
    expect(row).toMatchObject({ status: "failed", error: "That address is not an RSS feed we can read." });
  });

  it("mixes several feeds newest first and keeps to the number asked for", async () => {
    const site = await makeSite("alpha");
    const a = scriptedFeed([good([["A1", "Wed, 04 Nov 2026 10:00:00 GMT"], ["A2", "Mon, 02 Nov 2026 10:00:00 GMT"]])]);
    const b = scriptedFeed([good([["B1", "Tue, 03 Nov 2026 10:00:00 GMT"], ["B2", "Sun, 01 Nov 2026 10:00:00 GMT"]])]);
    await refreshFeed(site.id, "https://a.example.com/feed", a);
    await refreshFeed(site.id, "https://b.example.com/feed", b);
    const loaded = await loadArticles(site.id, [{ url: "https://a.example.com/feed" }, { url: "https://b.example.com/feed" }], 3);
    expect(loaded.articles.map((article) => article.title)).toEqual(["A1", "B1", "A2"]);
  });

  it("adds a feed only once it has answered as a feed", async () => {
    const site = await makeSite("alpha");
    const editor = await editorFor(site.id);

    await expect(addFeed(editor, "http://news.example.com/feed.xml")).rejects.toThrow("The link must start with https://");
    await expect(addFeed(editor, "https://10.0.0.5/feed.xml")).rejects.toThrow(/cannot be used/);
    await expect(addFeed(editor, "https://localhost/feed.xml")).rejects.toThrow(/cannot be used/);
    await expect(addFeed(editor, "https://news.example.com/missing.xml")).rejects.toThrow(/could not find/);
    fakeSetFeed("https://news.example.com/page", "<html><body>Not a feed</body></html>");
    await expect(addFeed(editor, "https://news.example.com/page")).rejects.toThrow(/not an RSS feed/);
    expect((await loadFrontPage(site.id)).draft.feeds).toEqual([]);

    fakeSetFeed(URL_A, feedXml("Example News", [["One", "Wed, 04 Nov 2026 10:00:00 GMT"]]));
    const added = await addFeed(editor, "news.example.com/feed.xml");
    expect(added.draft.feeds).toMatchObject([{ url: URL_A, title: "Example News" }]);
    expect(added.published.feeds).toEqual([]);
    await expect(addFeed(editor, URL_A)).rejects.toThrow(/already in your list/);

    // A blog's own address is accepted when the page names its feed.
    fakeSetFeed(
      "https://blog.example.com/",
      '<!doctype html><html><head><link rel="alternate" type="application/rss+xml" href="/rss.xml"><link rel="alternate" type="application/rss+xml" href="http://blog.example.com/plain-http.xml"></head><body>Blog</body></html>',
    );
    fakeSetFeed("https://blog.example.com/rss.xml", feedXml("The Blog", [["Blog post", "Tue, 03 Nov 2026 10:00:00 GMT"]]));
    const viaPage = await addFeed(editor, "https://blog.example.com/");
    expect(viaPage.draft.feeds.at(-1)).toMatchObject({ url: "https://blog.example.com/rss.xml", title: "The Blog" });
    // A page that points somewhere private is not followed.
    fakeSetFeed(
      "https://trap.example.com/",
      '<html><head><link rel="alternate" type="application/rss+xml" href="https://169.254.169.254/latest"></head></html>',
    );
    await expect(addFeed(editor, "https://trap.example.com/")).rejects.toThrow(/not an RSS feed/);

    // The draft shows the articles, newest first; the published page has no feed yet.
    expect((await loadFrontPageView(site, "draft", PUBLIC_LINKS)).view.articles.map((a) => a.title)).toEqual(["One", "Blog post"]);
    expect((await loadFrontPageView(site, "published", PUBLIC_LINKS)).view.articles).toEqual([]);
    await publish(editor);
    const live = await loadFrontPageView(site, "published", PUBLIC_LINKS);
    expect(live.view.articles.map((a) => a.title)).toEqual(["One", "Blog post"]);
    expect(live.view.sections).toContain("articles");
  });
});

describe("the chairs visitors see", () => {
  beforeEach(resetDatabase);

  const profile = (siteId: string, memberId: string, values: Partial<typeof schema.chairProfiles.$inferInsert>) =>
    platformDb().insert(schema.chairProfiles).values({ siteId, memberId, ...values });

  it("shows the chair first, then the co-chair, from their own profiles", async () => {
    const site = await makeSite("alpha");
    const coChair = await makeMember(site.id, "co_chair", "ben@platform.test");
    const chair = await makeMember(site.id, "chair", "ann@platform.test");
    await makeMember(site.id, "assistant", "amy@platform.test");
    await profile(site.id, chair.member.id, {
      firstName: "Ann",
      lastName: "Lee",
      phone: "(404) 555-0100",
      shortBio: "Ann's bio.",
      linkedinUrl: "https://www.linkedin.com/in/ann",
      vistageUrl: "https://vistage.com/chairs/ann.lee",
      bookingUrl: "javascript:alert(1)",
    });
    await profile(site.id, coChair.member.id, { firstName: "Ben", lastName: "Ray", title: "Vistage Master Chair" });

    const chairs = await loadPublicChairs(site.id);
    expect(chairs).toMatchObject([
      {
        name: "Ann Lee",
        title: "Vistage Chair",
        phone: "(404) 555-0100",
        bio: "Ann's bio.",
        linkedinUrl: "https://www.linkedin.com/in/ann",
        vistageUrl: "https://vistage.com/chairs/ann.lee",
        // A link that is not a web link is never shown.
        bookingUrl: "",
      },
      { name: "Ben Ray", title: "Vistage Master Chair" },
    ]);
  });

  it("shows two chairs only when the site is set to co-chairs and the feature is on", async () => {
    const site = await makeSite("alpha");
    const editor = await editorFor(site.id);
    const second = await makeMember(site.id, "co_chair");
    await platformDb().update(schema.users).set({ firstName: "Ann", lastName: "Lee" }).where(eq(schema.users.id, editor.userId));
    await profile(site.id, second.member.id, { firstName: "Ben", lastName: "Ray" });

    expect((await loadFrontPageView(site, "published", PUBLIC_LINKS)).view).toMatchObject({ co: false, chairs: [{ name: "Ann Lee" }] });
    await changeFrontPage(editor, { kind: "chairs", value: "co" });
    await publish(editor);
    expect((await loadFrontPageView(site, "published", PUBLIC_LINKS)).view).toMatchObject({
      co: true,
      chairs: [{ name: "Ann Lee" }, { name: "Ben Ray" }],
    });

    // Switched off by the super admin: back to one chair, whatever the setting says.
    await switchOn(site.id, "co_chairs", false);
    expect((await loadFrontPageView(site, "published", PUBLIC_LINKS)).view).toMatchObject({ co: false, chairs: [{ name: "Ann Lee" }] });
    await expect(changeFrontPage({ ...editor, coChairsOn: false }, { kind: "chairs", value: "co" })).rejects.toThrow(/not switched on/);
  });

  it("turns a phone number into a link a phone can dial", () => {
    expect(telHref("(404) 476-6300")).toBe("tel:+14044766300");
    expect(telHref("1-404-476-6300")).toBe("tel:+14044766300");
    expect(telHref("+44 20 7946 0958")).toBe("tel:+442079460958");
    expect(telHref("ext 12")).toBe("");
  });
});

describe("the first site", () => {
  beforeEach(resetDatabase);

  it("starts as drawn: the Classic page with its videos, feed and footer, and the chair's profile waiting", async () => {
    const site = await ensureFirstSite({ slug: "clarence-williams", name: "CEO Advisory Group" });
    const frontPage = await loadFrontPage(site.id);
    expect(frontPage.published).toEqual(firstSiteSettings());
    expect(frontPage.hasChanges).toBe(false);

    // Nobody has signed in yet, and the page already names its chair.
    const chairs = await loadPublicChairs(site.id);
    expect(chairs).toMatchObject([
      {
        name: "Clarence Williams",
        title: "Vistage Chair",
        phone: "(404) 476-6300",
        bio: FIRST_SITE_CHAIR.shortBio,
        vistageUrl: "https://vistage.com/chairs/clarence.williams",
        linkedinUrl: "https://www.linkedin.com/in/clarencewilliams/",
        bookingUrl: "https://calendly.com/clarencewilliams/ceo-private-peer-advisory-group-interview-15-mins",
      },
    ]);
  });

  it("makes that profile the owner's own the first time they sign in", async () => {
    const site = await ensureFirstSite({ slug: "clarence-williams", name: "CEO Advisory Group" });
    const owner = await makeUser("owner@platform.test", { superAdmin: true });
    await claimInvitations({ userId: owner.id, email: "owner@platform.test" });

    const profiles = await platformDb().select().from(schema.chairProfiles);
    expect(profiles).toHaveLength(1);
    expect(profiles[0]).toMatchObject({
      siteId: site.id,
      firstName: "Clarence",
      lastName: "Williams",
      title: "Vistage Chair",
      phone: "(404) 476-6300",
      vistageUrl: "https://vistage.com/chairs/clarence.williams",
    });
    expect(await loadPublicChairs(site.id)).toMatchObject([{ name: "Clarence Williams" }]);
  });

  it("never overwrites a front page or a profile that has been edited", async () => {
    const site = await ensureFirstSite({ slug: "clarence-williams", name: "CEO Advisory Group" });
    const owner = await makeUser("owner@platform.test", { superAdmin: true });
    await claimInvitations({ userId: owner.id, email: "owner@platform.test" });
    await changeFrontPage({ siteId: site.id, userId: owner.id, coChairsOn: true, landingPagesOn: true }, { kind: "template", value: "midnight" });
    await publish({ siteId: site.id, userId: owner.id, coChairsOn: true, landingPagesOn: true });
    await platformDb().update(schema.chairProfiles).set({ phone: "(555) 000-1111" });

    // The next publish of the app runs the same step again.
    await ensureFirstSite({ slug: "clarence-williams", name: "CEO Advisory Group" });
    expect((await loadFrontPage(site.id)).published.template).toBe("midnight");
    const [kept] = await platformDb().select().from(schema.chairProfiles);
    expect(kept.phone).toBe("(555) 000-1111");
    expect(await platformDb().select().from(schema.sites)).toHaveLength(1);
  });

  it("fills in a first site that was made before the front page existed", async () => {
    // As an earlier version left it: the site and a signed-in owner, nothing else.
    const site = await makeSite("clarence-williams");
    await makeMember(site.id, "chair", "owner@platform.test");
    await ensureFirstSite({ slug: "clarence-williams", name: "CEO Advisory Group" });
    expect((await loadFrontPage(site.id)).published).toEqual(firstSiteSettings());
    expect(await loadPublicChairs(site.id)).toMatchObject([{ name: "Clarence Williams", phone: "(404) 476-6300" }]);
  });
});

describe("site isolation: the front page tables", () => {
  beforeEach(resetDatabase);

  async function twoSites() {
    const a = await makeSite("alpha");
    const b = await makeSite("bravo");
    const editorA = await editorFor(a.id);
    const editorB = await editorFor(b.id);
    await changeFrontPage(editorA, { kind: "template", value: "modern" });
    await changeFrontPage(editorB, { kind: "template", value: "midnight" });
    const source = scriptedFeed([{ ok: true, body: feedXml("B News", [["Only for B", "Wed, 04 Nov 2026 10:00:00 GMT"]]) }]);
    await refreshFeed(b.id, "https://b.example.com/feed", source);
    return { a, b, editorA, editorB };
  }

  it("shows a site only its own front page and its own kept articles", async () => {
    const { a, b } = await twoSites();
    const pages = await siteDb(a.id, (tx) => tx.select().from(schema.siteFrontPages));
    expect(pages.map((p) => p.siteId)).toEqual([a.id]);
    expect(await siteDb(a.id, (tx) => tx.select().from(schema.siteFeedCache))).toEqual([]);
    const forB = await siteDb(b.id, (tx) => tx.select().from(schema.siteFeedCache));
    expect(forB.map((row) => row.siteId)).toEqual([b.id]);

    // Asking by the other site's id finds nothing.
    expect(await siteDb(a.id, (tx) => tx.select().from(schema.siteFrontPages).where(eq(schema.siteFrontPages.siteId, b.id)))).toEqual([]);
    // The same feed address on another site shares nothing.
    expect((await loadArticles(a.id, [{ url: "https://b.example.com/feed" }], 6, { source: scriptedFeed([{ ok: false, reason: "not_found" }]) })).articles).toEqual([]);
  });

  it("cannot change, delete or plant a row in another site", async () => {
    const { a, b } = await twoSites();
    const changed = await siteDb(a.id, (tx) =>
      tx.update(schema.siteFrontPages).set({ published: { template: "classic" } }).where(eq(schema.siteFrontPages.siteId, b.id)).returning(),
    );
    expect(changed).toEqual([]);
    const deleted = await siteDb(a.id, (tx) => tx.delete(schema.siteFeedCache).returning());
    expect(deleted).toEqual([]);
    await expect(
      siteDb(a.id, (tx) => tx.insert(schema.siteFeedCache).values({ siteId: b.id, url: "https://planted.example.com/feed" })),
    ).rejects.toThrow();
    await expect(siteDb(a.id, (tx) => tx.update(schema.siteFrontPages).set({ siteId: b.id }))).rejects.toThrow();

    expect((await loadFrontPage(b.id)).draft.template).toBe("midnight");
    expect(await platformDb().select().from(schema.siteFeedCache)).toHaveLength(1);
  });

  it("keeps one site's publish from touching another's", async () => {
    const { a, b, editorA } = await twoSites();
    await publish(editorA);
    expect((await loadFrontPage(a.id)).published.template).toBe("modern");
    const other = await loadFrontPage(b.id);
    expect(other.published.template).toBe("classic");
    expect(other.hasChanges).toBe(true);
  });
});
