import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import path from "node:path";
import { DESIGN_PORT, E2E_ENV, E2E_PORT } from "../../playwright.config";
import {
  drawnWith,
  expectAccessible,
  expectNoSidewaysScroll,
  expectNotFound,
  expectToMatchDesign,
  expectWithinScreen,
  open,
  phoneAt,
  rssFeed,
  setFeed,
  signIn,
  type DesignPart,
} from "./helpers";

/**
 * The front page, end to end: the public page in each template, and the
 * Front page settings screen with its draft, preview and publish.
 *
 * Two sites from the starting world are used. "clarence-williams" is the
 * first chair site exactly as the platform makes it. "delta" is the site these tests
 * change. Runs in order; each test builds on the one before.
 */
test.describe.configure({ mode: "serial" });

const SETTINGS = "/dashboard/delta/front-page";
const PREVIEW = "/preview/delta";
/** A chair site's public address in this test world. */
const at = (slug: string, pathname = "/") => `http://${slug}.localhost:${E2E_PORT}${pathname}`;

const YEAR = new Date().getFullYear();

// A real one-pixel PNG.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);
const asset = (name: string) => path.resolve("design/assets", name);

/** The six posts drawn in Main.dc.html, as the newsletter feed would give them. */
const DRAWN_POSTS = [
  ["Wed, 04 Nov 2026 09:00:00 -0500", "57d9279ea748752185b9d9339054ac64.webp", "Unlocking CEO Leadership Potential: How Peer Advisory Groups Accelerate Executive Growth", "Discover how a peer advisory group can unlock CEO leadership potential, drive executive growth, and foster better decision-making. Learn the benefits of peer collaboration, trust building, and strategic insights for overcoming business challenges."],
  ["Sat, 31 Oct 2026 09:00:00 -0400", "81881d778f74f8123c1e98d9e79c2a10.jpg", "Enhancing EBITDA Without Layoffs: Strategies For CEOs In Tough Times", "Discover how to improve EBITDA without layoffs using effective pricing strategies, operational efficiencies, and customer loyalty programs."],
  ["Fri, 30 Oct 2026 09:00:00 -0400", "09843eaec74995a343d51e360810a47d.jpg", "Navigating Economic Challenges: How To Improve EBITDA Without Layoffs", "Learn how to improve EBITDA through strategic pricing, operational efficiency, and enhancing customer loyalty without cutting your workforce. Explore effective business strategies now."],
  ["Thu, 29 Oct 2026 09:00:00 -0400", "1aac7767781586d6ed6aa51fb8597985.jpg", "Unlock Success: How Business Leaders Can Master Execution Strategies", "Explore effective leadership execution strategies to enhance business results and leadership development in your organization."],
  ["Wed, 28 Oct 2026 09:00:00 -0400", "3a648fc78eb25e1336cf7aff56301096.jpg", "How The Confidence Effect Is Reshaping Leadership For Success", "Explore how confidence in leadership is redefining success in organizations, highlighting inspiring stories and modern leadership strategies."],
  ["Tue, 27 Oct 2026 09:00:00 -0400", "5e5f7384433c9655b1436b4933530809.jpg", "Embracing The Confidence Effect: A New Era For Leadership Excellence", "Discover how 'The Confidence Effect in Leadership' cultivates successful leadership strategies and enhances employee engagement in modern workplaces."],
].map(([date, image, title, excerpt], index) => ({
  date,
  image: `https://design-assets.example.com/${image}`,
  title,
  excerpt,
  link: `https://ceo-advisory-group.com/newsletter/post-${index + 1}`,
}));

const DELTA_FEED = "https://feeds.example.com/delta.xml";

/** Article pictures come from the design's own files, so nothing leaves the machine. */
async function serveSamplePictures(page: Page) {
  await page.route("https://design-assets.example.com/**", (route) =>
    route.fulfill({ path: asset(new URL(route.request().url()).pathname.slice(1)) }),
  );
}

/** A visitor: a fresh browser with nobody signed in. */
async function visitor(browser: Browser, width = 1440) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await context.newPage();
  await serveSamplePictures(page);
  return page;
}

const sectionsOn = (page: Page) =>
  page.locator("[data-section]").evaluateAll((elements) => elements.map((element) => (element as HTMLElement).dataset.section));

const row = (page: Page, id: string) => page.locator(`.fp-sections li[data-section="${id}"]`);
const sectionOrder = (page: Page) =>
  page.locator(".fp-sections li[data-section]").evaluateAll((items) => items.map((item) => (item as HTMLElement).dataset.section));

async function publish(page: Page) {
  await expect(page.locator(".fp-state")).toHaveAttribute("data-saving", "false");
  await page.getByRole("button", { name: "Publish changes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Published. This is now what visitors see." })).toBeVisible();
  await expect(page.locator(".fp-state")).toHaveAttribute("data-changes", "false");
}

const chairsChoice = (page: Page, name: "Single chair" | "Co-chairs") =>
  page.getByRole("group", { name: "Chairs" }).getByRole("button", { name });

/** Waits until every change made on the screen has reached the draft. */
const saved = (page: Page) => expect(page.locator(".fp-state")).toHaveAttribute("data-saving", "false");

async function hasChanges(page: Page) {
  await saved(page);
  await expect(page.locator(".fp-state")).toHaveAttribute("data-changes", "true");
}

test.beforeAll(async ({ request }) => {
  // The first site's newsletter, before anybody reads the page.
  await setFeed(request, "https://ceo-advisory-group.com/newsletter", rssFeed("Articles & News", DRAWN_POSTS));
  await setFeed(
    request,
    DELTA_FEED,
    rssFeed("Delta Feed", [
      { title: "Delta post one", date: "Mon, 07 Dec 2026 10:00:00 GMT", excerpt: "The newest post.", link: "https://feeds.example.com/one", image: "https://design-assets.example.com/81881d778f74f8123c1e98d9e79c2a10.jpg" },
      // A feed is somebody else's text: this post tries to bring markup with it.
      { title: 'Delta <script>window.__pwned = 1</script>post two <img src=x onerror="window.__pwned = 2">', date: "Sun, 06 Dec 2026 10:00:00 GMT", excerpt: "<b>Bold claim</b> and a <a href=\"javascript:alert(1)\">link</a>.", link: "https://feeds.example.com/two" },
      { title: "Delta post three", date: "Sat, 05 Dec 2026 10:00:00 GMT", excerpt: "Third.", link: "https://feeds.example.com/three" },
      { title: "Delta post four", date: "Fri, 04 Dec 2026 10:00:00 GMT", excerpt: "Fourth.", link: "https://feeds.example.com/four" },
      { title: "Delta post five", date: "Thu, 03 Dec 2026 10:00:00 GMT", excerpt: "Fifth.", link: "https://feeds.example.com/five" },
      { title: "Delta post six", date: "Wed, 02 Dec 2026 10:00:00 GMT", excerpt: "Sixth.", link: "https://feeds.example.com/six" },
      { title: "Delta post seven", date: "Tue, 01 Dec 2026 10:00:00 GMT", excerpt: "Seventh.", link: "https://feeds.example.com/seven" },
    ]),
  );
});

/* ------------------------------------------------------------------ the first site, as drawn */

test.describe("the first site comes out as drawn in Main.dc.html", () => {
  /** Everything a reader would call the page: its sections, headings, paragraphs and pictures, with where each sits. */
  async function snapshot(page: Page) {
    await page.evaluate(() => document.fonts.ready);
    return page.evaluate(() => {
      const box = (element: Element) => {
        const rect = element.getBoundingClientRect();
        const round = (value: number) => Math.round(value * 2) / 2;
        return { x: round(rect.x), y: round(rect.y + window.scrollY), w: round(rect.width), h: round(rect.height) };
      };
      const style = (element: Element, props: string[]) => {
        const computed = getComputedStyle(element);
        return Object.fromEntries(props.map((prop) => [prop, computed[prop as keyof CSSStyleDeclaration] as string]));
      };
      const type = ["color", "fontSize", "fontWeight", "fontStyle", "lineHeight", "textAlign", "letterSpacing"];
      const words = (element: Element) => (element.textContent ?? "").replace(/\s+/g, " ").trim();
      const all = (selector: string) => [...document.querySelectorAll(selector)];
      return {
        pageHeight: document.documentElement.scrollHeight,
        sections: all("section, footer").map((element) => ({
          ...box(element),
          ...style(element, ["backgroundColor", "borderTopColor", "borderTopWidth", "color"]),
        })),
        headings: all("h1, h2, h3").map((element) => ({ tag: element.tagName, text: words(element), ...box(element), ...style(element, type) })),
        paragraphs: all("p").map((element) => ({ text: words(element), ...box(element), ...style(element, type) })),
        pictures: all("img").map((element) => ({ alt: element.getAttribute("alt"), ...box(element) })),
        posts: all("article").map((element) => ({ ...box(element), ...style(element, ["borderTopColor", "borderTopWidth", "borderTopLeftRadius", "backgroundColor"]) })),
        footer: { text: words(document.querySelector("footer")!), ...style(document.querySelector("footer")!, [...type, "paddingTop", "paddingBottom"]) },
        // The drawing calls the family "Open Sans" and the app "OpenSans"; the files are the same.
        fontsLoaded: ["OpenSans 700 normal", "Roboto 500 normal"].every((wanted) =>
          [...document.fonts].some((face) => `${face.family.replace(/["' ]/g, "")} ${face.weight} ${face.style}` === wanted && face.status === "loaded"),
        ),
      };
    });
  }

  /** Parts that are not headings or paragraphs, measured by their own colours, type and sizes. */
  const PARTS: DesignPart[] = [
    { name: "page", design: ".sc-host > div", built: ".cl", props: ["backgroundColor", "color", "overflowX"] },
    { name: "wrap", design: ".wrap", built: ".cl-wrap", props: ["width", "paddingLeft", "paddingRight"] },
    { name: "hero tint", design: ".sec-hero > div:first-child", built: ".cl-tint-hero", props: ["backgroundColor"] },
    { name: "hero section", design: ".sec-hero", built: ".cl-sec-hero", props: ["backgroundPositionX", "backgroundSize", "backgroundRepeat", "height"] },
    { name: "hero button", design: ".hero-right a.cta", built: ".cl-cta-hero", props: ["width", "height", "fontSize", "lineHeight", "fontWeight", "color", "backgroundImage", "borderTopLeftRadius", "textAlign"] },
    { name: "hero phone line", design: ".hero-right > div:nth-child(2)", built: ".cl-hero-phone", props: ["fontSize", "lineHeight", "color", "marginTop"] },
    { name: "hero video frame", design: ".hero-right > div:nth-child(3)", built: ".cl-hero-video", props: ["width", "height", "borderTopWidth", "borderTopColor", "borderTopLeftRadius", "backgroundColor", "marginTop"] },
    { name: "play button", design: ".yt-play", built: ".yt-play", props: ["width", "height", "left", "top"] },
    { name: "Vistage link line", design: "section:nth-of-type(2) .two > div:first-child > div", built: ".cl-vistage-more", props: ["fontSize", "lineHeight", "color", "marginTop"] },
    { name: "Vistage link", design: "section:nth-of-type(2) .two > div:first-child > div a", built: ".cl-vistage-more a", props: ["color", "textDecorationLine"] },
    { name: "quote", design: "section:nth-of-type(2) .two > div:last-child > div", built: ".cl-quote", props: ["fontSize", "lineHeight", "fontStyle", "color", "width"] },
    { name: "platform tint", design: ".sec-platform > div:first-child", built: ".cl-tint-platform", props: ["backgroundColor"] },
    { name: "platform video frame", design: ".sec-platform .two > div:first-child > div", built: ".cl-platform-video .cl-frame", props: ["width", "height", "borderTopWidth", "borderTopColor"] },
    { name: "platform text box", design: ".sec-platform .two > div:last-child", built: ".cl-platform-text", props: ["backgroundColor", "paddingTop", "paddingLeft", "paddingBottom", "width", "height"] },
    { name: "video title bar", design: ".yt-title", built: ".yt-title", props: ["paddingTop", "paddingLeft", "paddingBottom", "color", "backgroundImage"] },
    { name: "video badge", design: ".yt-avatar", built: ".yt-avatar", props: ["width", "height", "backgroundColor", "fontSize", "fontWeight", "letterSpacing", "borderTopLeftRadius"] },
    { name: "video title", design: ".yt-name", built: ".yt-name", props: ["fontSize", "fontWeight", "lineHeight", "whiteSpace", "textOverflow", "width"] },
    { name: "video channel", design: ".yt-chan", built: ".yt-chan", props: ["fontSize", "opacity"] },
    { name: "member video grid", design: ".three", built: ".cl-three", props: ["columnGap", "rowGap", "marginTop", "width", "height"] },
    { name: "member video frame", design: ".three > div", built: ".cl-three > .cl-frame", props: ["width", "height", "borderTopWidth", "borderTopColor"] },
    { name: "promo banner", design: 'a[href="#vistage"]', built: ".cl-banner", props: ["width", "height", "marginTop"] },
    { name: "meeting tint", design: ".sec-meeting > div:first-child", built: ".cl-tint-meeting", props: ["backgroundColor"] },
    { name: "meeting video frame", design: ".sec-meeting .two > div:first-child > div", built: ".cl-meeting-grid .cl-frame", props: ["width", "height", "borderTopWidth", "borderTopColor"] },
    { name: "meeting button", design: ".sec-meeting a.cta", built: ".cl-cta-meeting", props: ["width", "height", "paddingTop", "paddingBottom", "backgroundImage", "borderTopLeftRadius", "color", "marginTop"] },
    { name: "meeting button words", design: ".sec-meeting a.cta > span:first-child", built: ".cl-cta-big", props: ["fontSize", "lineHeight", "fontWeight", "width"] },
    { name: "meeting button phone", design: ".sec-meeting a.cta > span:last-child", built: ".cl-cta-small", props: ["fontSize", "lineHeight", "fontWeight"] },
    { name: "post grid", design: ".posts", built: ".cl-posts", props: ["gridTemplateColumns", "columnGap", "rowGap", "marginTop", "height"] },
    { name: "post picture", design: ".posts article img", built: ".cl-post-img", props: ["width", "height", "objectFit"] },
    { name: "post body", design: ".posts article > div", built: ".cl-post-body", props: ["paddingTop", "paddingLeft", "paddingBottom"] },
    { name: "post date", design: ".posts article span", built: ".cl-post-date", props: ["fontSize", "lineHeight", "fontWeight", "fontStyle", "color", "marginTop"] },
    { name: "post title link", design: ".posts article h3 a", built: ".cl-post h3 a", props: ["color", "textDecorationLine"] },
    { name: "post read more", design: ".posts article > div > a", built: ".cl-post-more", props: ["fontSize", "lineHeight", "fontWeight", "color", "width", "textAlign", "marginTop", "textDecorationLine"] },
    { name: "post read more mark", design: ".posts article > div > a span", built: ".cl-post-more span", props: ["color"] },
    { name: "footer link", design: "footer a", built: ".cl-foot a", props: ["color", "textDecorationLine", "fontSize"] },
  ];

  test("same sections, wording, colours, type, spacing and picture sizes", async ({ browser }) => {
    const page = await visitor(browser);
    await page.goto(at("clarence-williams"));
    await expect(page.locator(".cl-post")).toHaveCount(6);
    const built = await snapshot(page);

    const designContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const designPage = await designContext.newPage();
    await designPage.goto(`http://localhost:${DESIGN_PORT}/Main.dc.html`);
    await designPage.waitForSelector("footer");
    const design = await snapshot(designPage);
    await designPage.close();

    // The drawing prints the year it was drawn in; the site prints this year.
    const thisYear = (text: string) => text.replace("© 2026", `© ${YEAR}`);
    design.footer.text = thisYear(design.footer.text);

    // Section order and every heading and paragraph, word for word.
    expect(built.headings.map((h) => `${h.tag}: ${h.text}`)).toEqual(design.headings.map((h) => `${h.tag}: ${h.text}`));
    expect(built.paragraphs.map((p) => p.text)).toEqual(design.paragraphs.map((p) => p.text));
    // Two departures from the drawing, both asked for since it was made: the
    // town is written once, not twice, and the footer ends with a Login link.
    const drawnFooter = `${design.footer.text.replace("Alpharetta, GA 30005, Alpharetta, GA 30005", "Alpharetta, GA 30005")}Login`;
    expect(built.footer.text).toBe(drawnFooter);
    expect(built.pictures.map((p) => p.alt)).toEqual(design.pictures.map((p) => p.alt));

    // Where everything sits and how it is set: the same, to the half pixel.
    expect(design.fontsLoaded, "the drawing's fonts must load for its measurements to mean anything").toBe(true);
    expect(built.fontsLoaded).toBe(true);
    expect(built.pageHeight).toBe(design.pageHeight);
    expect(built.sections).toEqual(design.sections);
    expect(built.headings).toEqual(design.headings);
    expect(built.paragraphs).toEqual(design.paragraphs);
    expect(built.pictures).toEqual(design.pictures);
    expect(built.posts).toEqual(design.posts);
    expect(built.footer).toEqual({ ...design.footer, text: drawnFooter });

    await expectToMatchDesign(page, browser, "Main.dc.html", PARTS, "footer");

    // The post titles are set in the original's serif face.
    expect(await page.locator(".cl-post h3").first().evaluate((el) => getComputedStyle(el).fontFamily)).toContain("Times New Roman");
    expect(await drawnWith(page, ".cl-hero-label")).toEqual(["Open Sans"]);
    await page.context().close();
  });

  test("its videos sit where the drawing puts them, and every booking button goes to /interview", async ({ browser }) => {
    const page = await visitor(browser);
    await page.goto(at("clarence-williams"));
    expect(await sectionsOn(page)).toEqual(["hero", "vistage", "platform", "testimonials", "meeting", "articles"]);

    const play = (section: string) => page.locator(`[data-section="${section}"] a.yt`);
    await expect(play("hero")).toHaveAttribute("href", "https://www.youtube.com/watch?v=-aHPCXLaE-c");
    await expect(play("platform")).toHaveAttribute("href", "https://www.youtube.com/watch?v=Meps5POt3Fk");
    await expect(play("testimonials")).toHaveCount(3);
    await expect(play("testimonials").nth(0)).toHaveAttribute("href", "https://www.youtube.com/watch?v=CtKW6apsGS4");
    await expect(play("testimonials").nth(1)).toHaveAttribute("href", "https://www.youtube.com/watch?v=_s6LU4f7iCo");
    await expect(play("testimonials").nth(2)).toHaveAttribute("href", "https://www.youtube.com/watch?v=qnm40Eai5AA");
    await expect(play("meeting")).toHaveAttribute("href", "https://www.youtube.com/watch?v=wVnd0OF2FMM");
    // The titles on the cards are the videos' own, which the drawing shows cut short.
    for (const [index, drawn] of ["Rose Paving CEO Ed Campbell | Vistage Member Story", "Vistage Member Story: PMMC President", "CEO success story: Vistage member"].entries()) {
      expect(await play("testimonials").nth(index).locator(".yt-name").innerText()).toContain(drawn);
    }

    const book = page.getByRole("link", { name: /Book a CEO Interview/ });
    await expect(book).toHaveCount(2);
    for (const link of await book.all()) await expect(link).toHaveAttribute("href", "/interview");
    await expect(page.locator(".cl-banner")).toHaveAttribute("href", "https://www.vistage.com/");
    await expect(page.getByRole("link", { name: "HERE" })).toHaveAttribute("href", "https://vistage.com/chairs/clarence.williams");
    await expect(page.getByRole("link", { name: "Connect with me on LinkedIn" })).toHaveAttribute("href", "https://www.linkedin.com/in/clarencewilliams/");
    await expect(page.locator(".cl-foot a")).toHaveText(["Contact Us", "Terms of Service", "Privacy Policy", "Login"]);

    // Search engines and shared links get the site's own title and description.
    await expect(page).toHaveTitle("CEO Advisory Group | Clarence Williams, Vistage Chair");
    const description = await page.locator('meta[name="description"]').getAttribute("content");
    expect(description).toMatch(/^As a Vistage Chair, I bring together and facilitate high-impact peer advisory groups/);
    expect(description!.length).toBeLessThanOrEqual(160);
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", "CEO Advisory Group | Clarence Williams, Vistage Chair");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /^http:\/\/clarence-williams\.localhost/);
    await page.context().close();
  });

  test("nothing is asked of a video site until a visitor presses play", async ({ browser }) => {
    const page = await visitor(browser);
    const outside: string[] = [];
    page.on("request", (request) => {
      const host = new URL(request.url()).hostname;
      if (/youtube|ytimg|vimeo|google/.test(host)) outside.push(request.url());
    });
    await page.route("https://www.youtube-nocookie.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<p>player</p>" }));
    await page.goto(at("clarence-williams"));
    await page.waitForLoadState("networkidle");
    await expect(page.locator("iframe")).toHaveCount(0);
    expect(outside).toEqual([]);

    await page.locator('[data-section="hero"] a.yt').click();
    const player = page.locator('[data-section="hero"] iframe');
    await expect(player).toHaveAttribute("src", "https://www.youtube-nocookie.com/embed/-aHPCXLaE-c?autoplay=1&rel=0");
    await expect(player).toHaveAttribute("title", /What Is Vistage/);
    expect(outside).toEqual(["https://www.youtube-nocookie.com/embed/-aHPCXLaE-c?autoplay=1&rel=0"]);
    await page.context().close();
  });

  test("its booking button leads to the CEO interview form", async ({ request }) => {
    const response = await request.get("/interview", {
      headers: { "x-site-host": "clarence-williams.localhost", "x-edge-secret": E2E_ENV.EDGE_SHARED_SECRET },
      maxRedirects: 0,
    });
    // The form comes first; the booking link is where a visitor goes once it is sent.
    expect(response.status()).toBe(200);
    const body = await response.text();
    expect(body).toContain("Start with a 15-minute call");
    expect(body).not.toContain("calendly.com");
  });

  test("meets WCAG AA apart from the colours the original itself uses", async ({ browser }) => {
    const page = await visitor(browser);
    await page.goto(at("clarence-williams"));
    await page.waitForLoadState("networkidle");
    const options = { page } as unknown as ConstructorParameters<typeof AxeBuilder>[0];
    const results = await new AxeBuilder(options).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();

    // Template 1 is a replica of the owner's current page, reproduced colour
    // for colour. These are the places where that page itself falls short of
    // AA; they are listed so that nothing else can join them unnoticed.
    const drawn: Record<string, RegExp> = {
      // The grey post date and the grey footer line.
      "color-contrast": /cl-post-date|^footer$|^a\[href\$="(contact|terms|privacy)"\]$/,
      // "HERE" is told from its sentence by colour alone.
      "link-in-text-block": /cl-vistage-more/,
    };
    const unexpected = results.violations.flatMap((violation) =>
      violation.nodes
        .map((node) => node.target.join(" "))
        .filter((target) => !(drawn[violation.id] && drawn[violation.id].test(target)))
        .map((target) => `${violation.id}: ${target}`),
    );
    expect(unexpected, unexpected.join("\n")).toEqual([]);
    await page.context().close();
  });
});

/* ------------------------------------------------------------------ who can reach what */

test("Front page settings and the preview are for the people who may edit this site's front page", async ({ page, browser }) => {
  // An assistant starts without this screen.
  await signIn(page, "drew@e2e.test");
  await expect(page.getByRole("navigation", { name: "Dashboard" }).getByRole("link", { name: "Front page" })).toHaveCount(0);
  await expectNotFound(page, SETTINGS);
  await expectNotFound(page, PREVIEW);
  await expectNotFound(page, `${PREVIEW}/terms`);

  // Another site's chair.
  await signIn(page, "bob@e2e.test");
  await expectNotFound(page, SETTINGS);
  await expectNotFound(page, PREVIEW);

  // Signed out: sent to sign in.
  await page.context().clearCookies();
  await page.goto(PREVIEW);
  await expect(page).toHaveURL(/\/sign-in/);

  // The preview and the dashboard do not exist on a site's own address.
  const guest = await visitor(browser);
  for (const address of [at("delta", "/preview/delta"), at("delta", SETTINGS), at("clarence-williams", "/preview/delta")]) {
    const response = await guest.goto(address);
    expect(response?.status(), address).toBe(404);
  }
  await guest.context().close();
});

/* ------------------------------------------------------------------ the settings screen */

test("a chair whose profile came with the site lands on Front page, with every card as drawn", async ({ page }) => {
  await signIn(page, "dana@e2e.test");
  await expect(page).toHaveURL(/\/dashboard\/delta\/front-page$/);
  await expect(page.getByRole("heading", { level: 1, name: "Front page" })).toBeVisible();
  await expect(page.locator(".page-kicker")).toHaveText("delta.localhost");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText([
    "Sections",
    "Hero wording",
    "Logo",
    "Videos",
    "Footer and legal pages",
    "Template",
    "Articles & RSS feeds",
    "Promo banner (ad)",
  ]);
  // Hero wording is not in the drawing: its three boxes, in plain words.
  const heroWording = page.locator("section[aria-labelledby='hero-copy-h']");
  await expect(heroWording.locator("label")).toHaveText(["Small heading", "Headline", "Opening paragraph"]);
  // And the four kinds of section a chair can add.
  await expect(page.getByLabel("Kind of section").locator("option")).toHaveText(["Text and image", "Call to action", "Highlights", "Questions and answers"]);

  await expect(page.locator(".fp-section-name")).toHaveText([
    "Header and hero",
    "Vistage bar",
    "Meet your co-chairs",
    "How the Vistage platform works",
    "Member testimonials",
    "Promo banner (ad)",
    "What happens at a group meeting",
    "Articles & News",
    "Closing call to action",
  ]);
  await expect(page.locator(".fp-section-note").nth(2)).toHaveText("Profile cards. Appears when Chairs is set to Co-chairs");
  // "Header and hero" is always on: it has no switch and cannot be moved.
  const hero = page.locator(".fp-sections li").first();
  await expect(hero.locator(".fp-section-status")).toHaveText("Always on");
  await expect(hero.getByRole("switch")).toHaveCount(0);
  await expect(hero.getByRole("button")).toHaveCount(0);
  await expect(page.locator(".fp-sections").getByRole("switch")).toHaveCount(8);

  // A new chair site: Classic, the general Vistage videos, no hero video, no feed, the default logo.
  await expect(page.getByRole("radio", { name: "Classic (original)" })).toBeChecked();
  await expect(chairsChoice(page, "Single chair")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".fp-videos tbody tr")).toHaveCount(5);
  expect(await page.locator(".fp-videos tbody select").evaluateAll((selects) => selects.map((select) => (select as HTMLSelectElement).value))).toEqual([
    "platform",
    "testimonials",
    "testimonials",
    "testimonials",
    "meeting",
  ]);
  await expect(page.locator(".fp-feeds tbody")).toContainText("No feeds yet.");
  await expect(page.getByAltText("Current logo")).toHaveAttribute("src", "/brand/cag-logo.png");
  await expect(page.getByRole("button", { name: "3 columns (default)" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Posts to show")).toHaveValue("6");
  await expect(page.locator(".fp-state")).toHaveText("Everything here is published. Changes you make are saved as a draft until you publish.");

  // The parts of the page are listed beneath it in the sidebar, as drawn.
  const nav = page.getByRole("navigation", { name: "Dashboard" });
  await expect(nav.locator("a.nav-part")).toHaveText(["Template", "Logo", "Videos", "Articles & RSS feeds", "Promo banner"]);
  await expect(page.getByRole("link", { name: "Preview" })).toHaveAttribute("href", PREVIEW);
  await expect(page.getByRole("link", { name: "Edit chair profiles and photos" })).toHaveAttribute("href", "/dashboard/delta/profile");
});

test("a section is switched off and others reordered; the preview shows the draft, visitors see no change until it is published", async ({ page, browser }) => {
  // Frames come late here, as on a busy machine: a move must give the keyboard
  // back to its handle at once, not a frame later, when it would pull the
  // keyboard off whatever the chair went on to.
  await page.addInitScript(() => {
    window.requestAnimationFrame = (callback) => window.setTimeout(() => callback(performance.now()), 400) as unknown as number;
  });
  await signIn(page, "dana@e2e.test");
  await open(page, SETTINGS);
  const guest = await visitor(browser);

  await guest.goto(at("delta"));
  const before = ["hero", "vistage", "platform", "testimonials", "meeting"];
  expect(await sectionsOn(guest)).toEqual(before);
  // No hero video until the chair adds one.
  await expect(guest.locator('[data-section="hero"] a.yt')).toHaveCount(0);

  // Off: How the Vistage platform works.
  const platform = page.getByRole("switch", { name: "Show How the Vistage platform works" });
  await platform.click();
  await expect(platform).not.toBeChecked();
  await expect(row(page, "platform").locator(".fp-section-status")).toHaveText("Hidden");
  await hasChanges(page);
  await expect(page.locator(".fp-state")).toHaveText("You have changes that visitors cannot see yet. Preview them, then publish.");

  // Drag: What happens at a group meeting goes to the top.
  await row(page, "meeting").dragTo(row(page, "vistage"));
  await expect.poll(() => sectionOrder(page)).toEqual(["meeting", "vistage", "cochairs", "platform", "testimonials", "banner", "articles", "closing"]);

  // Keyboard: the handle takes the arrow keys, and says where the section went.
  const handle = page.getByRole("button", { name: "Move Member testimonials", exact: true });
  await handle.focus();
  await page.keyboard.press("ArrowUp");
  await expect.poll(() => sectionOrder(page)).toEqual(["meeting", "vistage", "cochairs", "testimonials", "platform", "banner", "articles", "closing"]);
  await page.keyboard.press("ArrowUp");
  await expect.poll(() => sectionOrder(page)).toEqual(["meeting", "vistage", "testimonials", "cochairs", "platform", "banner", "articles", "closing"]);
  await expect(page.getByText("Member testimonials moved to position 4 of 9.")).toBeAttached();
  await expect(handle).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => sectionOrder(page)).toEqual(["meeting", "vistage", "cochairs", "testimonials", "platform", "banner", "articles", "closing"]);
  await page.keyboard.press("ArrowUp");
  await expect.poll(() => sectionOrder(page)).toEqual(["meeting", "vistage", "testimonials", "cochairs", "platform", "banner", "articles", "closing"]);
  // The switch still works from the keyboard after a move.
  await platform.focus();
  await page.keyboard.press("Space");
  await expect(platform).toBeChecked();
  await expect(platform).not.toHaveAttribute("data-busy", "true");
  await page.keyboard.press("Space");
  await expect(platform).not.toBeChecked();
  await expect(platform).not.toHaveAttribute("data-busy", "true");

  // The draft is kept: it is still there after a reload.
  await open(page, SETTINGS);
  expect(await sectionOrder(page)).toEqual(["meeting", "vistage", "testimonials", "cochairs", "platform", "banner", "articles", "closing"]);
  await expect(platform).not.toBeChecked();
  await hasChanges(page);

  // The preview shows the draft...
  const preview = await page.context().newPage();
  await preview.goto(PREVIEW);
  await expect(preview.getByText("Preview of your draft.")).toBeVisible();
  // The banner is drawn inside the testimonials section when it follows straight after it.
  expect(await sectionsOn(preview)).toEqual(["hero", "meeting", "vistage", "testimonials"]);
  await expect(preview.locator('[data-section="testimonials"] .cl-banner')).toHaveCount(1);
  await preview.getByRole("link", { name: "Back to Front page settings" }).click();
  await expect(preview).toHaveURL(/\/dashboard\/delta\/front-page$/);
  await preview.close();

  // ...and visitors still see the published page.
  await guest.reload();
  expect(await sectionsOn(guest)).toEqual(before);

  await publish(page);
  await guest.reload();
  expect(await sectionsOn(guest)).toEqual(["hero", "meeting", "vistage", "testimonials"]);
  await guest.context().close();
});

test("the template is changed in the draft, previewed, then published", async ({ page, browser }) => {
  await signIn(page, "dana@e2e.test");
  await open(page, SETTINGS);
  const guest = await visitor(browser);

  await page.getByRole("radio", { name: "Modern" }).check();
  await expect(page.getByRole("radio", { name: "Modern" })).toBeChecked();
  await hasChanges(page);

  const preview = await page.context().newPage();
  await preview.goto(PREVIEW);
  await expect(preview.locator(".mo")).toHaveAttribute("data-template", "modern");
  // Modern has the closing band that Classic does not.
  expect(await sectionsOn(preview)).toEqual(["hero", "meeting", "vistage", "testimonials", "closing"]);

  await guest.goto(at("delta"));
  await expect(guest.locator(".cl")).toHaveCount(1);
  await expect(guest.locator(".mo")).toHaveCount(0);

  await publish(page);
  await guest.reload();
  await expect(guest.locator(".mo")).toHaveAttribute("data-template", "modern");
  await expect(guest.locator(".mo")).toHaveAttribute("data-hero", "centered"); // no hero video yet

  await page.getByRole("radio", { name: "Midnight" }).check();
  await hasChanges(page);
  await preview.reload();
  await expect(preview.locator(".mo")).toHaveAttribute("data-template", "midnight");
  await guest.reload();
  await expect(guest.locator(".mo")).toHaveAttribute("data-template", "modern");
  await publish(page);
  await guest.reload();
  await expect(guest.locator(".mo")).toHaveAttribute("data-template", "midnight");
  expect(await guest.locator(".mo").evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(10, 26, 41)");
  await preview.close();
  await guest.context().close();
});

test("a video is added by link or embed code, placed, played and removed", async ({ page, browser }) => {
  await signIn(page, "dana@e2e.test");
  await open(page, SETTINGS);
  const videos = page.locator("#videos");
  const rows = videos.locator("tbody tr");
  const field = page.getByLabel("Add a video");
  const add = videos.getByRole("button", { name: "Add video" });

  // Only YouTube and Vimeo links are read.
  for (const bad of ["https://example.com/video.mp4", "<script>alert(1)</script>", '<iframe src="https://evil.example/embed/abcDEF12345"></iframe>']) {
    await field.fill(bad);
    await add.click();
    await expect(videos.getByRole("alert")).toHaveText(
      "That is not a YouTube or Vimeo link we can read. Paste the video's link or its embed code.",
    );
  }
  await expect(rows).toHaveCount(5);

  // By link.
  await field.fill("https://youtu.be/e2eHERO0001");
  await add.click();
  await expect(rows).toHaveCount(6);
  const added = rows.nth(5);
  await expect(added.locator(".fp-video-title")).toHaveText("Sample YouTube video e2eHERO0001");
  await expect(added.locator(".fp-source")).toHaveText("YouTube");
  await expect(added.locator("td").nth(1)).toHaveText("youtube.com/watch?v=e2eHERO0001");
  await expect(added.locator("img")).toHaveAttribute("src", /^\/files\/[0-9a-f-]{36}\/video-e2eHERO0001\.png$/);
  await expect(added.getByRole("combobox")).toHaveValue("testimonials");
  await expect(field).toHaveValue("");
  await expect(videos.getByRole("status").filter({ hasText: "Video added." })).toBeVisible();

  // The same video twice is refused.
  await field.fill("https://www.youtube.com/watch?v=e2eHERO0001");
  await add.click();
  await expect(videos.getByRole("alert")).toHaveText("That video is already in your list.");

  // By embed code. The code itself is never put on a page: only the video's id is kept.
  await field.fill('<iframe src="https://player.vimeo.com/video/99900002?h=abc123def4" width="640" height="360" onload="window.__pwned = 3"></iframe>');
  await add.click();
  await expect(rows).toHaveCount(7);
  const vimeo = rows.nth(6);
  await expect(vimeo.locator(".fp-source")).toHaveText("Vimeo");
  await expect(vimeo.locator("td").nth(1)).toHaveText("vimeo.com/99900002/abc123def4");
  await expect(vimeo.locator(".fp-no-preview")).toHaveText("No preview");
  await expect(page.locator("iframe")).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();

  // Shown in: Hero.
  await page.getByRole("combobox", { name: "Where Sample YouTube video e2eHERO0001 is shown" }).selectOption({ label: "Hero" });
  await expect(page.getByRole("combobox", { name: "Where Sample YouTube video e2eHERO0001 is shown" })).toHaveValue("hero");
  await hasChanges(page);

  const preview = await page.context().newPage();
  await preview.route("https://www.youtube-nocookie.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<p>player</p>" }));
  await preview.goto(PREVIEW);
  const heroVideo = preview.locator('[data-section="hero"] a.yt');
  await expect(heroVideo).toHaveAttribute("href", "https://www.youtube.com/watch?v=e2eHERO0001");
  await expect(heroVideo.locator("img")).toHaveAttribute("src", /^\/files\//);
  // The Vimeo video joined the testimonials. Four videos and one row of three: each visit shows three of them.
  await expect(preview.locator('[data-section="testimonials"] a.yt')).toHaveCount(3);
  // It takes its turn, with no picture and no markup from the pasted code.
  const vimeoCard = preview.locator('[data-section="testimonials"] a.yt[href="https://vimeo.com/99900002/abc123def4"]');
  await expect(async () => {
    await preview.reload();
    await expect(vimeoCard).toHaveCount(1, { timeout: 1000 });
  }).toPass();
  await expect(vimeoCard.locator("img")).toHaveCount(0);
  await expect(preview.locator("iframe")).toHaveCount(0);
  await heroVideo.click();
  await expect(preview.locator('[data-section="hero"] iframe')).toHaveAttribute(
    "src",
    "https://www.youtube-nocookie.com/embed/e2eHERO0001?autoplay=1&rel=0",
  );
  await preview.close();

  // Visitors do not have it yet.
  const guest = await visitor(browser);
  await guest.goto(at("delta"));
  await expect(guest.locator('[data-section="hero"] a.yt')).toHaveCount(0);

  // Remove the Vimeo video, then publish.
  await page.getByRole("button", { name: "Remove Sample Vimeo video 99900002" }).click();
  await expect(rows).toHaveCount(6);
  await publish(page);
  await guest.reload();
  await expect(guest.locator('[data-section="hero"] a.yt')).toHaveAttribute("href", "https://www.youtube.com/watch?v=e2eHERO0001");
  await expect(guest.locator('[data-section="testimonials"] a.yt')).toHaveCount(3);
  // With a hero video, Midnight puts it beneath the words, in the middle.
  await expect(guest.locator(".mo")).toHaveAttribute("data-hero", "centered");
  await guest.context().close();
});

test("Member testimonials shows three videos or six, a different set each visit", async ({ page, browser }) => {
  await signIn(page, "dana@e2e.test");
  await open(page, SETTINGS);
  const videos = page.locator("#videos");
  const rows = videos.locator("tbody tr");
  const count = (name: string) => page.getByRole("group", { name: "Videos in Member testimonials" }).getByRole("button", { name });
  const short = page.getByTestId("testimonials-short");
  /** The member videos on a page, as their links, with where each card sits. */
  const cards = (view: Page) =>
    view.locator('[data-section="testimonials"] a.yt').evaluateAll((links) =>
      links.map((link) => ({ href: link.getAttribute("href") ?? "", top: Math.round(link.getBoundingClientRect().top + window.scrollY), left: Math.round(link.getBoundingClientRect().left) })),
    );
  const STORIES = ["e2eSTORY001", "e2eSTORY002", "e2eSTORY003", "e2eSTORY004"];
  const all = ["CtKW6apsGS4", "_s6LU4f7iCo", "qnm40Eai5AA", ...STORIES].map((id) => `https://www.youtube.com/watch?v=${id}`);

  // One row of three to start with. Delta has no landing pages, so no video can be kept for them.
  await expect(count("3 videos (default)")).toHaveAttribute("aria-pressed", "true");
  await expect(rows.first().locator("option")).toHaveText(["Hero", "Platform section", "Testimonials", "Group meeting"]);
  await expect(videos).not.toContainText("Landing pages");

  // Six asked for with three to show: the screen says why one row still shows.
  await count("6 videos").click();
  await expect(count("6 videos")).toHaveAttribute("aria-pressed", "true");
  await expect(short).toHaveText("Two rows need at least six Testimonials videos. You have 3, so one row shows for now.");
  await hasChanges(page);
  const preview = await page.context().newPage();
  await preview.goto(PREVIEW);
  await expect(preview.locator('[data-section="testimonials"] a.yt')).toHaveCount(3);

  // Four more member stories: seven Testimonials videos, so two full rows.
  for (const [index, id] of STORIES.entries()) {
    await page.getByLabel("Add a video").fill(`https://youtu.be/${id}`);
    await videos.getByRole("button", { name: "Add video" }).click();
    await expect(rows).toHaveCount(7 + index);
  }
  await expect(short).toHaveCount(0);
  await saved(page);

  // Two rows of three in each design, every video a different one, all from the Testimonials videos.
  for (const template of ["Classic (original)", "Modern", "Midnight"]) {
    await page.getByRole("radio", { name: template, exact: true }).check();
    await saved(page);
    await preview.reload();
    const shown = await cards(preview);
    expect(shown, template).toHaveLength(6);
    expect(new Set(shown.map((card) => card.href)).size, template).toBe(6);
    expect(shown.every((card) => all.includes(card.href)), template).toBe(true);
    expect(new Set(shown.slice(0, 3).map((card) => card.top)).size, template).toBe(1);
    expect(new Set(shown.slice(3).map((card) => card.top)).size, template).toBe(1);
    expect(shown[3].top, template).toBeGreaterThan(shown[0].top);
    expect(shown.slice(3).map((card) => card.left), template).toEqual(shown.slice(0, 3).map((card) => card.left));
  }

  // Each visit is dealt afresh: over a few visits the videos, or their order, change.
  const visits = new Set<string>();
  for (let turn = 0; turn < 6; turn += 1) {
    await preview.reload();
    visits.add((await cards(preview)).map((card) => card.href).join(" "));
  }
  expect(visits.size).toBeGreaterThan(1);
  await preview.close();

  // Visitors keep their three until it is published. On a phone the six sit one above the other.
  const guest = await visitor(browser);
  await guest.goto(at("delta"));
  await expect(guest.locator('[data-section="testimonials"] a.yt')).toHaveCount(3);
  await publish(page);
  await guest.reload();
  await expect(guest.locator('[data-section="testimonials"] a.yt')).toHaveCount(6);
  await guest.context().close();
  const phone = await (await browser.newContext(phoneAt(390))).newPage();
  await phone.goto(at("delta"));
  const stacked = await cards(phone);
  expect(stacked).toHaveLength(6);
  expect(new Set(stacked.map((card) => card.top)).size).toBe(6);
  await expectNoSidewaysScroll(phone);
  await phone.context().close();

  // Back to one row: three of the seven, and not always the same three.
  await count("3 videos (default)").click();
  await publish(page);
  const again = await visitor(browser);
  const picked = new Set<string>();
  for (let turn = 0; turn < 8; turn += 1) {
    await again.goto(at("delta"));
    const shown = await cards(again);
    expect(shown).toHaveLength(3);
    expect(new Set(shown.map((card) => card.top)).size).toBe(1);
    for (const card of shown) picked.add(card.href);
  }
  expect(picked.size).toBeGreaterThan(3);
  expect([...picked].every((href) => all.includes(href))).toBe(true);
  await again.context().close();

  // The four stories leave again, so the page is back to its own three for what follows.
  for (const id of STORIES) await page.getByRole("button", { name: `Remove Sample YouTube video ${id}` }).click();
  await expect(rows).toHaveCount(6);
  await publish(page);
});

test("a feed is added and its articles appear, as plain text, in the layout chosen", async ({ page, browser }) => {
  await signIn(page, "dana@e2e.test");
  await open(page, SETTINGS);
  const feeds = page.locator("#feeds");
  const field = page.getByLabel("Add an RSS feed");
  const add = feeds.getByRole("button", { name: "Add feed" });

  for (const [address, message] of [
    ["http://feeds.example.com/delta.xml", "The link must start with https://"],
    ["https://127.0.0.1/feed.xml", "That address cannot be used. Enter a public web address."],
    ["https://localhost/feed.xml", "That address cannot be used. Enter a public web address."],
    ["https://feeds.example.com/nothing-here.xml", "We could not find that address. Check the spelling."],
  ]) {
    await field.fill(address);
    await add.click();
    await expect(feeds.getByRole("alert")).toHaveText(message);
  }
  await expect(feeds.locator("tbody")).toContainText("No feeds yet.");

  await field.fill(DELTA_FEED);
  await add.click();
  const feedRow = feeds.locator("tbody tr");
  await expect(feedRow.locator(".row-title")).toHaveText("Delta Feed");
  await expect(feedRow.locator("th .cell-text")).toHaveText("feeds.example.com/delta.xml");
  await expect(feedRow.locator("td").first()).toHaveText("6 latest");
  await expect(field).toHaveValue("");
  await hasChanges(page);

  const preview = await page.context().newPage();
  await serveSamplePictures(preview);
  await preview.goto(PREVIEW);
  const posts = preview.locator('[data-section="articles"] article');
  await expect(posts).toHaveCount(6);
  await expect(posts.first().locator("h3")).toHaveText("Delta post one");
  await expect(posts.first().locator(".mo-post-date")).toHaveText("December 07.2026");
  await expect(posts.first().locator("h3 a")).toHaveAttribute("href", "https://feeds.example.com/one");
  await expect(posts.first().locator("img")).toHaveAttribute("src", "https://design-assets.example.com/81881d778f74f8123c1e98d9e79c2a10.jpg");
  // Markup in a feed is words, never markup.
  await expect(posts.nth(1).locator("h3")).toHaveText("Delta post two");
  await expect(posts.nth(1).locator("p")).toHaveText("Bold claim and a link .");
  await expect(posts.nth(1).locator("p a, p b, script, img[onerror]")).toHaveCount(0);
  expect(await preview.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  expect(await preview.locator('[data-section="articles"] .mo-posts').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length)).toBe(3);
  await expect(preview.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Articles & News" })).toHaveAttribute("href", "#articles");

  // Two columns, three posts.
  await page.getByRole("button", { name: "2 columns" }).click();
  await expect(page.getByRole("button", { name: "2 columns" })).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("Posts to show").selectOption("3");
  await expect(feedRow.locator("td").first()).toHaveText("3 latest");
  await saved(page);
  await preview.reload();
  await expect(posts).toHaveCount(3);
  expect(await preview.locator('[data-section="articles"] .mo-posts').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length)).toBe(2);
  await preview.close();

  // Nothing of this reaches visitors until it is published.
  const guest = await visitor(browser);
  await guest.goto(at("delta"));
  await expect(guest.locator('[data-section="articles"]')).toHaveCount(0);
  await publish(page);
  await guest.reload();
  await expect(guest.locator('[data-section="articles"] article')).toHaveCount(3);
  await guest.context().close();

  // Back to the drawn layout for the rest of the run.
  await page.getByRole("button", { name: "3 columns (default)" }).click();
  await page.getByLabel("Posts to show").selectOption("6");
  await expect(feedRow.locator("td").first()).toHaveText("6 latest");
  await saved(page);
  await publish(page);
});

test("a logo is uploaded, set on white, hidden, and put back to the default", async ({ page }) => {
  await signIn(page, "dana@e2e.test");
  await open(page, SETTINGS);
  const logo = page.locator("#logo");
  const preview = await page.context().newPage();

  // Only a PNG is taken.
  await page.getByLabel("Logo file").setInputFiles({ name: "logo.jpg", mimeType: "image/jpeg", buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]) });
  await expect(logo.getByRole("alert")).toHaveText("That file type is not accepted. Upload a PNG image.");
  await page.getByLabel("Logo file").setInputFiles({ name: "big.png", mimeType: "image/png", buffer: Buffer.concat([PNG, Buffer.alloc(1024 * 1024)]) });
  await expect(logo.getByRole("alert")).toHaveText("That file is too large. The limit is 1 MB.");
  await expect(page.getByAltText("Current logo")).toHaveAttribute("src", "/brand/cag-logo.png");

  await page.getByLabel("Logo file").setInputFiles({ name: "delta logo.png", mimeType: "image/png", buffer: PNG });
  await expect(logo.getByRole("status").filter({ hasText: "Logo uploaded." })).toBeVisible();
  await expect(page.getByAltText("Current logo")).toHaveAttribute("src", /^\/files\/[0-9a-f-]{36}\/delta-logo\.png$/);
  // The sidebar wears it too.
  await expect(page.locator(".dash-brand img")).toHaveAttribute("src", /^\/files\/[0-9a-f-]{36}\/delta-logo\.png$/);
  await hasChanges(page);

  await preview.goto(PREVIEW);
  await expect(preview.locator(".mo-logo-head img")).toHaveAttribute("src", /^\/files\/[0-9a-f-]{36}\/delta-logo\.png$/);
  await expect(preview.locator(".mo-logo-closing img")).toHaveAttribute("src", /^\/files\//);
  await expect(preview.locator(".mo-logo-white")).toHaveCount(0);

  // Logo background: White.
  await logo.getByRole("button", { name: "White" }).click();
  await expect(logo.getByRole("button", { name: "White" })).toHaveAttribute("aria-pressed", "true");
  await expect(logo.locator(".fp-logo-plate-white")).toHaveCount(1);
  await saved(page);
  await preview.reload();
  await expect(preview.locator(".mo-logo-head.mo-logo-white")).toHaveCount(1);
  expect(await preview.locator(".mo-logo-head").evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(255, 255, 255)");
  // An uploaded logo keeps its own colours on the white plate.
  expect(await preview.locator(".mo-logo-head img").evaluate((el) => getComputedStyle(el).filter)).toBe("none");

  // Hidden.
  const show = page.getByRole("switch", { name: "Show the logo on the site" });
  await show.click();
  await expect(show).not.toBeChecked();
  await expect(logo.locator(".fp-section-status")).toHaveText("Hidden");
  await expect(page.getByAltText("Current logo")).toHaveCount(0);
  await saved(page);
  await preview.reload();
  await expect(preview.locator(".mo-logo")).toHaveCount(0);
  await expect(preview.locator(".mo-brand-name")).toHaveText("Delta CEO Group");

  // Back: shown, the default logo, no background. On white the default (white) logo is drawn dark.
  await show.click();
  await expect(show).toBeChecked();
  await logo.getByRole("button", { name: "Use default logo" }).click();
  await expect(page.getByAltText("Current logo")).toHaveAttribute("src", "/brand/cag-logo.png");
  expect(await page.getByAltText("Current logo").evaluate((el) => getComputedStyle(el).filter)).toBe("brightness(0)");
  await logo.getByRole("button", { name: "None" }).click();
  await expect(logo.getByRole("button", { name: "None" })).toHaveAttribute("aria-pressed", "true");
  expect(await page.getByAltText("Current logo").evaluate((el) => getComputedStyle(el).filter)).toBe("none");
  await saved(page);
  await preview.reload();
  await expect(preview.locator(".mo-logo-head img")).toHaveAttribute("src", "/brand/cag-logo.png");
  await preview.close();
  // Everything was put back, so there is nothing to publish.
  await expect(page.locator(".fp-state")).toHaveAttribute("data-changes", "false");
});

test("the promo banner is replaced, linked, switched off and removed", async ({ page }) => {
  await signIn(page, "dana@e2e.test");
  await open(page, SETTINGS);
  const banner = page.locator("#banner");
  const preview = await page.context().newPage();

  await expect(banner.getByAltText(/^Current promo banner: Vistage/)).toHaveAttribute("src", "/front-page/promo-banner.jpg");
  await expect(page.getByLabel("Link when clicked")).toHaveValue("https://www.vistage.com/");

  // The banner rule takes a JPG or PNG, not a PDF.
  await page.getByLabel("Banner image file").setInputFiles({ name: "ad.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7 ") });
  await expect(banner.getByRole("alert")).toHaveText("That file type is not accepted. Upload a JPG or PNG image.");

  await page.getByLabel("Banner image file").setInputFiles(asset("35ce41955c8013119f4a9cc8f3e9d4b8.jpg"));
  await expect(banner.getByRole("status").filter({ hasText: "Banner image uploaded." })).toBeVisible();
  await expect(banner.getByAltText("Current promo banner")).toHaveAttribute("src", /^\/files\/[0-9a-f-]{36}\/35ce41955c8013119f4a9cc8f3e9d4b8\.jpg$/);

  // Link when clicked: a typed address is completed, and a script is refused.
  await page.getByLabel("Link when clicked").fill("javascript:alert(1)");
  await page.getByLabel("Link when clicked").blur();
  await expect(banner.getByRole("alert")).toHaveText("Enter the full link, such as https://example.com/page.");
  await page.getByLabel("Link when clicked").fill("example.com/offer");
  await page.getByLabel("Link when clicked").blur();
  await expect(page.getByLabel("Link when clicked")).toHaveValue("https://example.com/offer");
  await saved(page);

  await preview.goto(PREVIEW);
  const shown = preview.locator("a.mo-banner");
  await expect(shown).toHaveAttribute("href", "https://example.com/offer");
  await expect(shown.locator("img")).toHaveAttribute("src", /^\/files\//);

  // The switch here is the same one as in the Sections list.
  const show = page.getByRole("switch", { name: "Show promo banner on the front page" });
  await show.click();
  await expect(show).not.toBeChecked();
  await expect(page.getByRole("switch", { name: "Show Promo banner (ad)" })).not.toBeChecked();
  await expect(banner.locator("img.fp-banner")).toHaveAttribute("data-hidden", "true");
  await saved(page);
  await preview.reload();
  await expect(preview.locator(".mo-banner")).toHaveCount(0);
  await show.click();
  await expect(show).toBeChecked();

  // Remove image: nothing shows; the default can be brought back.
  await banner.getByRole("button", { name: "Remove image" }).click();
  await expect(banner.getByText("No image. Nothing shows on the front page.")).toBeVisible();
  await saved(page);
  await preview.reload();
  await expect(preview.locator(".mo-banner")).toHaveCount(0);
  await banner.getByRole("button", { name: "Use default image" }).click();
  await expect(banner.getByAltText(/^Current promo banner: Vistage/)).toHaveAttribute("src", "/front-page/promo-banner.jpg");
  await saved(page);
  await preview.reload();
  await expect(preview.locator("a.mo-banner img")).toHaveAttribute("src", "/front-page/promo-banner.jpg");
  await preview.close();
  await publish(page);
});

test("the footer line and the legal pages are the site's own", async ({ page, browser }) => {
  await signIn(page, "dana@e2e.test");
  await open(page, SETTINGS);
  const footer = page.locator("#footer");

  await page.getByLabel("Business name line").fill("a Delta Holdings Brand");
  await page.getByLabel("Address").fill("1 Main St, Atlanta, GA 30301");
  await page.getByLabel("Address").blur();
  await expect(footer.locator(".fp-footer-sample")).toHaveText(
    `© ${YEAR} Delta CEO Group | a Delta Holdings Brand All Rights Reserved. 1 Main St, Atlanta, GA 30301. Contact Us. Terms of Service . Privacy Policy`,
  );
  await page.getByLabel("Terms of Service page").fill("Delta terms, paragraph one.\n\nParagraph two with <b>markup</b> typed in.");
  await page.getByLabel("Terms of Service page").blur();
  await page.getByLabel("Contact Us page").fill("Write to us any time.");
  await page.getByLabel("Contact Us page").blur();
  await hasChanges(page);

  // The draft pages can be read in the preview before anyone else sees them.
  const preview = await page.context().newPage();
  await preview.goto(PREVIEW);
  await preview.locator("footer").getByRole("link", { name: "Terms of Service" }).click();
  await expect(preview).toHaveURL(/\/preview\/delta\/terms$/);
  await expect(preview.getByRole("heading", { level: 1, name: "Terms of Service" })).toBeVisible();
  await expect(preview.locator(".sp-text").first()).toHaveText("Delta terms, paragraph one.");
  await preview.close();

  const guest = await visitor(browser);
  await guest.goto(at("delta", "/terms"));
  await expect(guest.locator(".sp-text").first()).not.toHaveText("Delta terms, paragraph one.");

  await publish(page);

  await guest.goto(at("delta"));
  await expect(guest.locator("footer")).toHaveText(
    `© ${YEAR} Delta CEO Group | a Delta Holdings Brand All Rights Reserved. 1 Main St, Atlanta, GA 30301. Contact Us. Terms of Service . Privacy PolicyLogin`,
  );
  await guest.locator("footer").getByRole("link", { name: "Terms of Service" }).click();
  await expect(guest).toHaveURL(at("delta", "/terms"));
  await expect(guest).toHaveTitle("Terms of Service | Delta CEO Group");
  await expect(guest.getByRole("heading", { level: 1, name: "Terms of Service" })).toBeVisible();
  // What the chair wrote, then the box every legal page ends with.
  await expect(guest.locator(".sp-narrow > .sp-text")).toHaveText(["Delta terms, paragraph one.", "Paragraph two with <b>markup</b> typed in."]);
  await expect(guest.locator(".sp-contact-box .sp-text")).toHaveText("For questions about these Terms of Service, please visit our Contact Us page.");
  await expect(guest.locator(".sp-text b")).toHaveCount(0);
  await expectAccessible(guest);

  await guest.goto(at("delta", "/contact"));
  await expect(guest.getByRole("heading", { level: 1, name: "Contact Us" })).toBeVisible();
  await expect(guest.locator("main")).toContainText("Write to us any time.");
  await expect(guest.locator("main")).toContainText("Dana Chair, Vistage Chair");
  await expect(guest.getByRole("link", { name: "(555) 010-2000" })).toHaveAttribute("href", "tel:+15550102000");
  await expect(guest.locator("main")).toContainText("1 Main St, Atlanta, GA 30301");
  await expectAccessible(guest);

  await guest.goto(at("delta", "/privacy"));
  await expect(guest.getByRole("heading", { level: 1, name: "Privacy Policy" })).toBeVisible();
  await expect(guest.locator(".sp-brand")).toHaveAttribute("href", "/");

  // The first site keeps its own footer and its own pages.
  await guest.goto(at("clarence-williams", "/terms"));
  await expect(guest.locator("main")).not.toContainText("Delta terms");
  await expect(guest.locator("footer")).toContainText("CEO Advisory Group | an Agility Engineers, LLC Brand");
  await guest.context().close();
});

test("co-chairs: both chairs show together once the site is set to co-chairs, and only while the feature is on", async ({ page, browser }) => {
  // The co-chair signs in once, which makes the profile that came with their invitation their own.
  await signIn(page, "dev@e2e.test");
  await expect(page).toHaveURL(/\/dashboard\/delta\/front-page$/);
  // Each chair has a photo.
  for (const [email, picture] of [
    ["dev@e2e.test", "7415b814eed392b07bcd930c7a993206.jpg"],
    ["dana@e2e.test", "81074d7925f573d41307417eae1dba30.jpg"],
  ]) {
    await signIn(page, email);
    await open(page, "/dashboard/delta/profile");
    await page.locator('input[name="photo"]').setInputFiles(asset(picture));
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  }

  await open(page, SETTINGS);
  const guest = await visitor(browser);
  await chairsChoice(page, "Co-chairs").click();
  await expect(chairsChoice(page, "Co-chairs")).toHaveAttribute("aria-pressed", "true");
  await hasChanges(page);

  const preview = await page.context().newPage();
  await preview.goto(PREVIEW);
  await expect(preview.locator(".mo")).toHaveAttribute("data-co", "true");
  await expect(preview.locator(".mo-who-label")).toHaveText("Group Facilitators");
  await expect(preview.locator(".mo-who-name")).toHaveText("Dana Chair & Dev Cochair");
  await expect(preview.locator(".mo-who-title")).toHaveText("Vistage Co-Chairs");
  await expect(preview.locator(".mo-bubble img")).toHaveCount(2);
  await expect(preview.locator(".mo-hero-bio")).toHaveText(/^As Vistage Chairs, we bring together/);
  await expect(preview.getByRole("heading", { level: 2, name: "Meet Your Co-Chairs" })).toBeVisible();
  const cards = preview.locator('[data-section="cochairs"] article');
  await expect(cards.locator("h3")).toHaveText(["Dana Chair", "Dev Cochair"]);
  await expect(cards.nth(1)).toContainText("Dev spent twenty years running companies before becoming a chair.");
  await expect(cards.nth(1).getByRole("link", { name: "(555) 010-3000" })).toHaveAttribute("href", "tel:+15550103000");
  await expect(cards.nth(0).getByRole("link", { name: "Connect on LinkedIn" })).toHaveAttribute("href", /dana-chair-example/);
  await expect(preview.locator(".mo-closing-line")).toHaveText("Group Facilitators: Dana Chair & Dev Cochair, Vistage Co-Chairs");
  await preview.close();

  // Visitors still see one chair.
  await guest.goto(at("delta"));
  await expect(guest.locator(".mo")).toHaveAttribute("data-co", "false");
  await expect(guest.locator(".mo-who-name")).toHaveText("Dana Chair, Vistage Chair");
  await expect(guest.locator('[data-section="cochairs"]')).toHaveCount(0);

  await publish(page);
  await guest.reload();
  await expect(guest.locator(".mo-who-name")).toHaveText("Dana Chair & Dev Cochair");
  await expect(guest.locator('[data-section="cochairs"] article')).toHaveCount(2);
  await expect(guest).toHaveTitle("Delta CEO Group | Dana Chair & Dev Cochair, Vistage Co-Chairs");
  // Team & access reports the same setting.
  await open(page, "/dashboard/delta/team");
  await expect(page.getByRole("heading", { name: "This site has co-chairs" })).toBeVisible();

  // The super admin switches Co-chairs off for the site: one chair again, and the choice is no longer offered.
  const admin = await browser.newContext();
  const owner = await admin.newPage();
  await signIn(owner, "owner@e2e.test");
  await open(owner, "/admin/sites");
  const feature = owner.getByRole("switch", { name: "Co-chairs for delta.localhost" });
  await feature.click();
  await expect(feature).not.toBeChecked();
  await expect(feature).not.toHaveAttribute("data-busy", "true");

  await guest.reload();
  await expect(guest.locator(".mo")).toHaveAttribute("data-co", "false");
  await expect(guest.locator(".mo-who-name")).toHaveText("Dana Chair, Vistage Chair");
  await open(page, SETTINGS);
  await expect(page.getByText("Co-chairs is not switched on for your site.")).toBeVisible();
  await chairsChoice(page, "Single chair").click();
  await expect(chairsChoice(page, "Single chair")).toHaveAttribute("aria-pressed", "true");
  await expect(chairsChoice(page, "Co-chairs")).toBeDisabled();

  // Back on, and back to co-chairs, for the rest of the run.
  await feature.click();
  await expect(feature).toBeChecked();
  await expect(feature).not.toHaveAttribute("data-busy", "true");
  await admin.close();
  await open(page, SETTINGS);
  await chairsChoice(page, "Co-chairs").click();
  await expect(chairsChoice(page, "Co-chairs")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".fp-state")).toHaveAttribute("data-changes", "false");
  await guest.reload();
  await expect(guest.locator(".mo")).toHaveAttribute("data-co", "true");
  await guest.context().close();
});

test("an address shows its own site's page and nothing of another's", async ({ browser, request }) => {
  const guest = await visitor(browser);
  await guest.goto(at("delta"));
  const delta = await guest.locator("body").innerText();
  expect(delta).toContain("Delta CEO Group");
  expect(delta).toContain("Dana Chair");
  expect(delta).toContain("Delta post one");
  for (const other of ["CEO Advisory Group", "Clarence Williams", "(404) 476-6300", "Agility Engineers", "Unlocking CEO Leadership Potential"]) {
    expect(delta, other).not.toContain(other);
  }

  await guest.goto(at("clarence-williams"));
  const clarence = await guest.locator("body").innerText();
  expect(clarence).toContain("Clarence Williams, Vistage Chair");
  for (const other of ["Delta CEO Group", "Dana Chair", "Dev Cochair", "Delta post", "Delta Holdings", "(555) 010-2000"]) {
    expect(clarence, other).not.toContain(other);
  }
  // The first site is still exactly as it started: nothing done to delta touched it.
  await expect(guest.locator(".cl")).toHaveCount(1);
  expect(await sectionsOn(guest)).toEqual(["hero", "vistage", "platform", "testimonials", "meeting", "articles"]);
  await guest.context().close();

  // Through the Worker: the address the visitor used decides the site.
  const viaWorker = (host: string) => request.get("/", { headers: { "x-site-host": host, "x-edge-secret": E2E_ENV.EDGE_SHARED_SECRET } });
  expect(await (await viaWorker("delta.localhost")).text()).toContain("Delta CEO Group");
  expect(await (await viaWorker("delta.localhost")).text()).not.toContain("Clarence Williams");
  expect((await viaWorker("nobody.example.org")).status()).toBe(404);
  expect((await request.get("/sites/delta.localhost")).status()).toBe(404);
});

test("the booking button leads to the CEO interview form, and the preview says where the form hands off", async ({ page, browser, request }) => {
  const guest = await visitor(browser);
  await guest.goto(at("delta", "/interview"));
  await expect(guest.getByRole("heading", { level: 1, name: "Start with a 15-minute call" })).toBeVisible();
  await expect(guest.getByRole("button", { name: "Continue to pick a time" })).toBeVisible();
  await expectAccessible(guest);

  // No booking link yet: the preview says so.
  await signIn(page, "dana@e2e.test");
  await page.goto(`${PREVIEW}/interview`);
  await expect(page.locator("main")).toContainText("You have no booking link yet, so a visitor who sends this form is told you will be in touch.");

  await open(page, "/dashboard/delta/profile");
  await page.getByLabel("Booking link").fill("https://booking.example.com/dana");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();

  // The form still comes first: nobody is sent to the booking link before they have said who they are.
  const response = await request.get("/interview", {
    headers: { "x-site-host": "delta.localhost", "x-edge-secret": E2E_ENV.EDGE_SHARED_SECRET },
    maxRedirects: 0,
  });
  expect(response.status()).toBe(200);
  expect(await response.text()).not.toContain("booking.example.com");

  // The preview tells the chair where the form hands off, instead of leaving the dashboard.
  await page.goto(`${PREVIEW}/interview`);
  await expect(page.locator("main")).toContainText("On your site, a visitor who sends this form goes on to your booking link:");
  await expect(page.getByRole("link", { name: "https://booking.example.com/dana" })).toBeVisible();

  await guest.goto(at("delta"));
  for (const link of await guest.getByRole("link", { name: /Book a CEO Interview/ }).all()) {
    await expect(link).toHaveAttribute("href", "/interview");
  }
  await guest.context().close();
});

/* ------------------------------------------------------------------ against the drawings */

test.describe("matches the design", () => {
  const TYPE = ["fontSize", "fontWeight", "lineHeight", "color", "letterSpacing"];

  /** Parts shared by Modern.dc.html, Midnight.dc.html and ModernCoChairs.dc.html: one component, three settings. */
  const MODERN: DesignPart[] = [
    { name: "page", design: ".sc-host > div", built: ".mo", props: ["backgroundColor", "color"] },
    { name: "wrap", design: ".wrap", built: ".mo-wrap", props: ["width", "paddingLeft"] },
    { name: "hero tint", design: ".sec-hero > div:first-child", built: ".mo-hero-tint", props: ["backgroundImage"] },
    { name: "header", design: "header", built: ".mo-header", props: ["paddingTop", "paddingBottom", "borderBottomColor", "borderBottomWidth", "width"] },
    { name: "site name", design: 'header a[href="#top"] > span:last-child', built: ".mo-brand-name", props: TYPE },
    { name: "header logo", design: 'header a[href="#top"] img', built: ".mo-logo-head img", props: ["height", "filter"] },
    { name: "menu link", design: ".navlinks a", built: ".mo-navlinks a", props: [...TYPE, "paddingTop", "paddingLeft", "textDecorationLine"] },
    { name: "header phone", design: 'header a[href^="tel:"]', built: ".mo-head-phone", props: [...TYPE, "minHeight", "columnGap"] },
    { name: "header button", design: "header a.btn", built: ".mo-header .mo-btn", props: [...TYPE, "backgroundColor", "minHeight", "paddingLeft", "paddingTop", "borderTopLeftRadius"] },
    { name: "hero grid", design: ".sec-hero .g2", built: ".mo-hero-grid", props: ["gridTemplateColumns", "columnGap", "rowGap", "paddingTop", "paddingBottom", "alignItems"] },
    { name: "hero words", design: ".sec-hero .g2 > div:first-child", built: ".mo-hero-text", props: ["textAlign", "maxWidth", "width"] },
    { name: "chair photo", design: ".sec-hero .g2 > div:first-child > div:first-child > div:first-child > div:first-child", built: ".mo-bubble", props: ["width", "height", "borderTopWidth", "borderTopColor", "borderTopLeftRadius", "boxShadow"] },
    { name: "headline", design: "h1.h1", built: ".mo-h1", props: [...TYPE, "marginTop", "textAlign"] },
    { name: "hero button row", design: ".sec-hero .g2 > div:first-child > div:last-child", built: ".mo-hero-buttons", props: ["marginTop", "columnGap", "justifyContent"] },
    { name: "hero booking button", design: ".sec-hero .g2 a.btn:first-child", built: ".mo-hero-buttons .mo-btn-accent", props: [...TYPE, "backgroundColor", "minHeight", "paddingLeft", "paddingTop", "borderTopLeftRadius", "boxShadow", "width", "height"] },
    { name: "hero video", design: ".sec-hero .g2 > div:last-child", built: ".mo-hero-video", props: ["maxWidth", "width"] },
    { name: "hero video frame", design: ".sec-hero .g2 > div:last-child > div", built: ".mo-video-frame-hero", props: ["borderTopLeftRadius", "borderTopColor", "boxShadow", "height"] },
    { name: "Vistage bar", design: ".trust", built: ".mo-trust", props: ["marginTop", "paddingTop", "paddingLeft", "backgroundColor", "borderTopColor", "borderTopLeftRadius", "boxShadow", "width", "height"] },
    { name: "Vistage logo plate", design: ".trust > div:first-child", built: ".mo-trust-logo", props: ["backgroundColor", "paddingTop", "paddingLeft", "borderTopLeftRadius", "width", "height"] },
    { name: "Vistage bar words", design: ".trust > div:nth-child(2)", built: ".mo-trust-text", props: ["fontSize", "lineHeight", "color"] },
    { name: "Vistage bar link", design: ".trust > div:nth-child(2) a", built: ".mo-trust-text a", props: ["color", "fontWeight"] },
    { name: "LinkedIn button", design: ".trust > a img", built: ".mo-trust-linkedin img", props: ["width", "height"] },
    { name: "platform section", design: "#platform", built: ".mo-sec-platform", props: ["paddingTop", "paddingBottom"] },
    { name: "platform grid", design: "#platform .g2", built: ".mo-platform", props: ["gridTemplateColumns", "columnGap", "alignItems"] },
    { name: "platform video", design: "#platform .g2 > div:first-child", built: ".mo-video-frame-plain", props: ["borderTopLeftRadius", "boxShadow", "width", "height"] },
    { name: "accent bar", design: "#platform .g2 > div:last-child > div:first-child", built: ".mo-sec-platform .mo-bar", props: ["width", "height", "backgroundColor", "borderTopLeftRadius"] },
    { name: "platform heading", design: "#platform h2", built: ".mo-h2-platform", props: [...TYPE, "marginTop", "width", "height"] },
    { name: "platform words", design: "#platform p", built: ".mo-platform-text", props: [...TYPE, "marginTop", "height"] },
    { name: "members section", design: "#members", built: ".mo-sec-members", props: ["paddingTop", "paddingBottom", "backgroundColor"] },
    { name: "members heading", design: "#members h2", built: ".mo-sec-members .mo-h2", props: [...TYPE, "marginTop", "textAlign"] },
    { name: "member cards", design: "#members .g3", built: ".mo-members", props: ["gridTemplateColumns", "columnGap", "marginTop"] },
    { name: "member card", design: "#members .g3 > a", built: ".mo-member", props: ["backgroundColor", "borderTopColor", "borderTopLeftRadius", "boxShadow", "width"] },
    { name: "member card words", design: "#members .g3 > a > div:last-child", built: ".mo-member-text", props: ["paddingTop", "paddingLeft", "paddingBottom"] },
    { name: "member card title", design: "#members .g3 > a > div:last-child > div:first-child", built: ".mo-member-title", props: TYPE },
    { name: "member card channel", design: "#members .g3 > a > div:last-child > div:last-child", built: ".mo-member-chan", props: ["fontSize", "color", "marginTop"] },
    { name: "promo banner", design: "#members .wrap > a", built: ".mo-banner", props: ["width", "height", "marginTop", "borderTopLeftRadius", "boxShadow"] },
    { name: "meeting tint", design: "#meeting > div:first-child", built: ".mo-band-tint", props: ["backgroundColor"] },
    { name: "meeting wrap", design: "#meeting .wrap", built: ".mo-meeting-wrap", props: ["paddingTop", "paddingBottom"] },
    { name: "meeting heading", design: "#meeting h2", built: ".mo-h2-meeting", props: [...TYPE, "marginTop", "textAlign", "height"] },
    { name: "meeting lead", design: "#meeting p", built: ".mo-meeting-lead", props: [...TYPE, "marginTop", "maxWidth", "textAlign"] },
    { name: "meeting grid", design: "#meeting .g2", built: ".mo-meeting", props: ["gridTemplateColumns", "columnGap", "marginTop", "alignItems"] },
    { name: "meeting video", design: "#meeting .g2 > div:first-child", built: ".mo-video-frame-band", props: ["borderTopLeftRadius", "borderTopColor", "boxShadow", "width", "height"] },
    { name: "meeting box", design: "#book", built: ".mo-meeting-box", props: ["paddingTop", "paddingLeft", "paddingBottom", "backgroundColor", "borderTopColor", "borderTopLeftRadius", "textAlign", "width"] },
    { name: "meeting icon", design: "#book img", built: ".mo-meeting-box img", props: ["width", "height"] },
    { name: "meeting result", design: "#book p", built: ".mo-meeting-box p", props: [...TYPE, "marginTop", "height"] },
    { name: "meeting button", design: "#book a.btn", built: ".mo-meeting-box .mo-btn", props: [...TYPE, "backgroundColor", "marginTop", "width", "minHeight", "borderTopLeftRadius"] },
    { name: "meeting phone", design: '#book a[href^="tel:"]', built: ".mo-meeting-phone", props: [...TYPE, "minHeight", "marginTop"] },
    { name: "articles section", design: "#articles", built: ".mo-sec-articles", props: ["paddingTop", "paddingBottom"] },
    { name: "articles heading", design: "#articles h2", built: ".mo-sec-articles .mo-h2", props: [...TYPE, "marginTop", "textAlign"] },
    { name: "post grid", design: "#articles .g3", built: ".mo-posts", props: ["gridTemplateColumns", "columnGap", "rowGap", "marginTop"] },
    { name: "post", design: "#articles article", built: ".mo-post", props: ["backgroundColor", "borderTopColor", "borderTopLeftRadius", "boxShadow", "width"] },
    { name: "post picture", design: "#articles article img", built: ".mo-post-img", props: ["width", "height", "objectFit"] },
    { name: "post body", design: "#articles article > div", built: ".mo-post-body", props: ["paddingTop", "paddingLeft", "paddingBottom"] },
    { name: "post date", design: "#articles article span", built: ".mo-post-date", props: ["fontSize", "fontWeight", "fontStyle", "color"] },
    { name: "post title", design: "#articles article h3", built: ".mo-post h3", props: [...TYPE, "marginTop"] },
    { name: "post words", design: "#articles article p", built: ".mo-post p", props: [...TYPE, "marginTop"] },
    { name: "post read more", design: "#articles article > div > a", built: ".mo-post-more", props: [...TYPE, "minHeight", "paddingTop", "columnGap"] },
    { name: "closing band", design: ".sc-host > div > section:nth-of-type(8)", built: ".mo-sec-closing", props: ["backgroundColor", "color"] },
    { name: "closing row", design: ".sc-host > div > section:nth-of-type(8) .wrap", built: ".mo-closing", props: ["paddingTop", "paddingBottom", "columnGap", "rowGap"] },
    { name: "closing logo", design: ".sc-host > div > section:nth-of-type(8) img", built: ".mo-logo-closing img", props: ["height"] },
    { name: "closing name", design: ".sc-host > div > section:nth-of-type(8) .wrap > div:first-child > div > div:first-child", built: ".mo-closing-name", props: TYPE },
    { name: "closing phone button", design: ".sc-host > div > section:nth-of-type(8) a.btn:first-child", built: ".mo-closing-buttons .mo-btn-outline", props: [...TYPE, "borderTopColor", "borderTopWidth", "borderTopLeftRadius", "minHeight", "paddingLeft"] },
    { name: "closing booking button", design: ".sc-host > div > section:nth-of-type(8) a.btn:last-child", built: ".mo-closing-buttons .mo-btn-accent", props: [...TYPE, "backgroundColor", "borderTopLeftRadius", "minHeight", "paddingLeft", "width", "height"] },
    // Not the padding at the sides: the built footer is wider there, to keep its line clear of the Login link the drawing does not have.
    { name: "footer", design: "footer", built: ".mo-foot", props: ["backgroundColor", "color", "fontSize", "lineHeight", "textAlign", "paddingTop", "paddingBottom"] },
  ];

  /** One chair: the name and title on one line, and the chair's own bio. */
  const SINGLE: DesignPart[] = [
    { name: "who label", design: ".sec-hero .g2 > div:first-child > div:first-child > div:last-child > div:first-child > div:first-child", built: ".mo-who-label", props: [...TYPE, "textTransform"] },
    { name: "who name", design: ".sec-hero .g2 > div:first-child > div:first-child > div:last-child > div:first-child > div:last-child", built: ".mo-who-name", props: [...TYPE, "marginTop"] },
    { name: "hero bio", design: ".sec-hero .g2 > div:first-child > p:nth-of-type(1)", built: ".mo-hero-bio", props: [...TYPE, "marginTop"] },
    { name: "closing line", design: ".sc-host > div > section:nth-of-type(8) .wrap > div:first-child > div > div:nth-child(2)", built: ".mo-closing-line", props: ["fontSize", "color", "marginTop"] },
  ];

  /** Two chairs: overlapping photos, the shared wording, and the Meet Your Co-Chairs cards. */
  const CO: DesignPart[] = [
    { name: "who label", design: ".sec-hero .g2 > div:first-child > div:first-child > div:last-child > div:last-child > div:first-child", built: ".mo-who-label", props: [...TYPE, "textTransform"] },
    { name: "who names", design: ".sec-hero .g2 > div:first-child > div:first-child > div:last-child > div:last-child > div:nth-child(2)", built: ".mo-who-name", props: [...TYPE, "marginTop"] },
    { name: "who title", design: ".sec-hero .g2 > div:first-child > div:first-child > div:last-child > div:last-child > div:nth-child(3)", built: ".mo-who-title", props: ["fontSize", "color", "marginTop"] },
    { name: "second chair photo", design: ".sec-hero .g2 > div:first-child > div:first-child > div:first-child > div:last-child", built: ".mo-bubble + .mo-bubble", props: ["width", "height", "marginLeft", "borderTopColor", "boxShadow", "zIndex"] },
    { name: "hero bio", design: ".sec-hero .g2 > div:first-child > p:nth-of-type(2)", built: ".mo-hero-bio", props: [...TYPE, "marginTop", "height"] },
    { name: "co-chairs section", design: "#chairs", built: ".mo-sec-chairs", props: ["paddingTop", "paddingBottom"] },
    { name: "co-chairs heading", design: "#chairs h2", built: ".mo-sec-chairs .mo-h2", props: [...TYPE, "marginTop", "textAlign"] },
    { name: "co-chair cards", design: "#chairs .g2", built: ".mo-chairs", props: ["gridTemplateColumns", "columnGap", "marginTop"] },
    { name: "co-chair card", design: "#chairs article", built: ".mo-chair", props: ["paddingTop", "paddingLeft", "backgroundColor", "borderTopColor", "borderTopLeftRadius", "boxShadow", "columnGap", "width"] },
    { name: "co-chair photo", design: "#chairs article > div:first-child", built: ".mo-chair-photo", props: ["width", "height", "borderTopWidth", "borderTopColor", "borderTopLeftRadius"] },
    { name: "co-chair name", design: "#chairs article h3", built: ".mo-chair h3", props: TYPE },
    { name: "co-chair title", design: "#chairs article h3 + div", built: ".mo-chair-title", props: [...TYPE, "textTransform", "marginTop"] },
    { name: "co-chair bio", design: "#chairs article p", built: ".mo-chair p", props: [...TYPE, "marginTop"] },
    { name: "co-chair link", design: "#chairs article a", built: ".mo-chair-links a", props: [...TYPE, "minHeight", "columnGap", "textDecorationLine"] },
    { name: "closing line", design: ".sc-host > div > section:nth-of-type(8) .wrap > div:first-child > div > div:nth-child(3)", built: ".mo-closing-line", props: ["fontSize", "color", "marginTop"] },
  ];

  /** The wording that is fixed in the drawing, in the order it appears. */
  const FIXED_HEADINGS = [
    "Imagine if you had a peer group of CEOs helping you deal with your most pressing issues.",
    "How the Vistage Platform Works | CEO Coaching & Peer Advisory for Business Growth",
    "See What Our Members Have To Say...",
    "What happens at a group meeting?",
    "Articles & News",
  ];

  /** Puts delta's published page in the state a drawing shows. */
  async function arrange(page: Page, options: { template: "Modern" | "Midnight"; chairs: "Single chair" | "Co-chairs" }) {
    await signIn(page, "dana@e2e.test");
    await open(page, SETTINGS);
    await page.getByRole("radio", { name: options.template, exact: true }).check();
    await expect(page.getByRole("radio", { name: options.template, exact: true })).toBeChecked();
    await chairsChoice(page, options.chairs).click();
    await expect(chairsChoice(page, options.chairs)).toHaveAttribute("aria-pressed", "true");
    await publish(page);
  }

  test("the drawn order is put back for delta, with every section showing", async ({ page }) => {
    await signIn(page, "dana@e2e.test");
    await open(page, SETTINGS);
    const platform = page.getByRole("switch", { name: "Show How the Vistage platform works" });
    await platform.click();
    await expect(platform).toBeChecked();
    // Move each section to its drawn place from the keyboard.
    const drawn = ["vistage", "cochairs", "platform", "testimonials", "banner", "meeting", "articles", "closing"];
    const names: Record<string, string> = {
      vistage: "Vistage bar",
      cochairs: "Meet your co-chairs",
      platform: "How the Vistage platform works",
      testimonials: "Member testimonials",
      banner: "Promo banner (ad)",
      meeting: "What happens at a group meeting",
      articles: "Articles & News",
      closing: "Closing call to action",
    };
    for (const [target, id] of drawn.entries()) {
      for (let guard = 0; guard < 8; guard += 1) {
        const order = await sectionOrder(page);
        const now = order.indexOf(id);
        if (now === target) break;
        await page.getByRole("button", { name: `Move ${names[id]}`, exact: true }).focus();
        await page.keyboard.press(now > target ? "ArrowUp" : "ArrowDown");
        await expect.poll(async () => (await sectionOrder(page)).indexOf(id)).toBe(now > target ? now - 1 : now + 1);
      }
    }
    expect(await sectionOrder(page)).toEqual(drawn);
    await publish(page);
  });

  test("Modern.dc.html: Template 2, one chair", async ({ page, browser }) => {
    await arrange(page, { template: "Modern", chairs: "Single chair" });
    const guest = await visitor(browser);
    await guest.goto(at("delta"));
    await expect(guest.locator(".mo")).toHaveAttribute("data-template", "modern");
    await expect(guest.locator(".mo")).toHaveAttribute("data-hero", "split");
    expect(await sectionsOn(guest)).toEqual(["hero", "vistage", "platform", "testimonials", "meeting", "articles", "closing"]);
    await expect(guest.locator("h1, h2")).toHaveText(FIXED_HEADINGS);
    await expect(guest.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveText(["How Vistage works", "Members", "Group meetings", "Articles & News"]);
    await expect(guest.locator(".mo-who-name")).toHaveText("Dana Chair, Vistage Chair");
    await expect(guest.locator(".mo-closing-line")).toHaveText("Group Facilitator: Dana Chair, Vistage Chair");
    await expect(guest.locator(".mo-bubble img")).toHaveCount(1);
    await expectToMatchDesign(guest, browser, "Modern.dc.html", [...MODERN, ...SINGLE], "footer");
    expect(await drawnWith(guest, ".mo-h1")).toEqual(["Open Sans"]);
    await expectAccessible(guest);
    await guest.context().close();
  });

  test("ModernCoChairs.dc.html: Template 2, co-chairs", async ({ page, browser }) => {
    await arrange(page, { template: "Modern", chairs: "Co-chairs" });
    const guest = await visitor(browser);
    await guest.goto(at("delta"));
    await expect(guest.locator(".mo")).toHaveAttribute("data-co", "true");
    expect(await sectionsOn(guest)).toEqual(["hero", "vistage", "cochairs", "platform", "testimonials", "meeting", "articles", "closing"]);
    await expect(guest.locator("h1, h2")).toHaveText([FIXED_HEADINGS[0], "Meet Your Co-Chairs", ...FIXED_HEADINGS.slice(1)]);
    await expect(guest.locator(".mo-hero-bio")).toHaveText(
      "As Vistage Chairs, we bring together and facilitate high-impact peer advisory groups of successful CEOs, executives, and business owners to unlock their full potential. With proven track records in executive coaching and strategic leadership, we're passionate about helping CEOs empower leadership within their organizations.",
    );
    await expectToMatchDesign(guest, browser, "ModernCoChairs.dc.html", [...MODERN, ...CO], "footer");
    await expectAccessible(guest);
    await guest.context().close();
  });

  test("Midnight.dc.html: Template 3", async ({ page, browser }) => {
    await arrange(page, { template: "Midnight", chairs: "Single chair" });
    const guest = await visitor(browser);
    await guest.goto(at("delta"));
    await expect(guest.locator(".mo")).toHaveAttribute("data-template", "midnight");
    await expect(guest.locator(".mo")).toHaveAttribute("data-hero", "centered");
    await expect(guest.locator("h1, h2")).toHaveText(FIXED_HEADINGS);
    await expectToMatchDesign(guest, browser, "Midnight.dc.html", [...MODERN, ...SINGLE], "footer");
    await expectAccessible(guest);

    // And with two chairs, in the dark theme.
    await chairsChoice(page, "Co-chairs").click();
    await expect(chairsChoice(page, "Co-chairs")).toHaveAttribute("aria-pressed", "true");
    await saved(page);
    await page.goto(PREVIEW);
    await expect(page.locator(".mo")).toHaveAttribute("data-co", "true");
    await expectAccessible(page);
    await open(page, SETTINGS);
    await chairsChoice(page, "Single chair").click();
    await expect(page.locator(".fp-state")).toHaveAttribute("data-changes", "false");
    await guest.context().close();
  });

  test("Dashboard.dc.html: Front page settings", async ({ page, browser }) => {
    await signIn(page, "dana@e2e.test");
    await open(page, SETTINGS);
    // The drawing shows Modern chosen.
    await page.getByRole("radio", { name: "Modern", exact: true }).check();
    await expect(page.getByRole("radio", { name: "Modern", exact: true })).toBeChecked();

    const parts: DesignPart[] = [
      { name: "main area", design: "main", built: ".dash-main", props: ["paddingTop", "paddingLeft", "paddingRight"] },
      { name: "page title", design: "main h1", built: ".page-title", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
      { name: "page kicker", design: "main header > div > div", built: ".page-kicker", props: ["fontSize", "fontWeight", "color"] },
      { name: "Preview button", design: "main header .btn:first-child", built: ".fp-head-actions a.btn", props: ["backgroundColor", "color", "minHeight", "borderTopLeftRadius", "borderTopColor", "fontSize", "fontWeight", "paddingLeft", "columnGap", "width", "height"] },
      { name: "Publish button", design: "main header .btn:last-child", built: ".fp-head-actions .btn-primary", props: ["backgroundColor", "color", "minHeight", "borderTopLeftRadius", "borderTopColor", "fontSize", "fontWeight", "paddingLeft", "width", "height"] },
      { name: "header buttons", design: "main header > div:last-child", built: ".fp-head-actions", props: ["columnGap", "display"] },
      { name: "sidebar part link", design: '.nav a[href="#templates"]', built: ".dash .nav a.nav-part", props: ["fontSize", "color", "minHeight", "marginLeft", "paddingLeft", "borderLeftWidth", "borderLeftColor"] },
      { name: "current sidebar link", design: '.nav a[aria-current="page"]', built: '.dash .nav a[aria-current="page"]', props: ["backgroundColor", "color"] },
      { name: "sidebar logo", design: "aside img", built: ".dash-brand img", props: ["height", "filter"] },
      { name: "card", design: "section.card", built: "section.card", props: ["backgroundColor", "borderTopLeftRadius", "borderTopColor", "paddingTop", "paddingLeft", "boxShadow"] },
      { name: "card heading", design: "section.card .h2", built: "section.card .h2", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
      { name: "help text", design: "section.card .help", built: "section.card .help", props: ["fontSize", "color", "lineHeight", "marginTop"] },
      { name: "main column", design: "main > div > div:first-child", built: ".col-main", props: ["rowGap", "width"] },
      { name: "side column", design: "main > div > div:last-child", built: ".fp-side", props: ["rowGap", "width"] },
      { name: "sections list", design: "#sec-h ~ div", built: ".fp-sections", props: ["marginTop", "borderTopColor", "borderTopWidth", "borderTopLeftRadius", "width", "height"] },
      { name: "section row", design: "#sec-h ~ div > div", built: ".fp-section", props: ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "columnGap", "borderBottomColor", "borderBottomWidth", "backgroundColor", "height"] },
      { name: "section handle", design: "#sec-h ~ div > div:nth-child(2) > span:first-child", built: ".fp-section:nth-child(2) .fp-grip", props: ["color", "width", "height"] },
      { name: "section name", design: "#sec-h ~ div > div > div > div:first-child", built: ".fp-section-name", props: ["fontSize", "lineHeight", "fontWeight", "color"] },
      { name: "section note", design: "#sec-h ~ div > div > div > div:last-child", built: ".fp-section-note", props: ["fontSize", "lineHeight", "color"] },
      { name: "section status", design: "#sec-h ~ div > div > span:nth-child(3)", built: ".fp-section-status", props: ["fontSize", "fontWeight", "color"] },
      { name: "switch target", design: ".sw", built: ".sw", props: ["width", "height"] },
      { name: "switch track", design: ".sw > span", built: ".sw-track", props: ["width", "height", "borderTopLeftRadius", "backgroundColor"] },
      { name: "switch knob", design: ".sw > span > span", built: ".sw-knob", props: ["width", "height", "backgroundColor", "top", "left"] },
      { name: "logo card head", design: "#logo > div:first-child", built: "#logo .fp-card-head", props: ["columnGap", "justifyContent", "alignItems"] },
      { name: "logo columns", design: "#logo > div:nth-of-type(2)", built: ".fp-logo-cols", props: ["marginTop", "columnGap", "rowGap"] },
      { name: "logo preview", design: "#logo > div:nth-of-type(2) > div:first-child > div:nth-child(2)", built: ".fp-logo-preview", props: ["backgroundColor", "paddingTop", "paddingLeft", "borderTopLeftRadius", "columnGap", "width", "height"] },
      { name: "logo preview picture", design: '#logo img[alt="Current logo"]', built: '#logo img[alt="Current logo"]', props: ["height", "width", "filter"] },
      { name: "logo preview name", design: "#logo > div:nth-of-type(2) > div:first-child > div:nth-child(2) > span:last-child", built: ".fp-logo-name", props: ["fontSize", "fontWeight", "color"] },
      { name: "upload button", design: "#logo .btn", built: "#logo .btn", props: ["backgroundColor", "color", "minHeight", "borderTopLeftRadius", "borderTopColor", "fontSize", "fontWeight", "paddingLeft", "width"] },
      { name: "label", design: "#logo .lbl", built: "#logo .lbl", props: ["fontSize", "fontWeight", "color", "marginBottom"] },
      { name: "choice", design: '[aria-label="Logo background"]', built: '[aria-label="Logo background"]', props: ["borderTopColor", "borderTopLeftRadius", "display", "height", "width"] },
      { name: "choice, chosen", design: '[aria-label="Logo background"] button[aria-pressed="true"]', built: '[aria-label="Logo background"] button[aria-pressed="true"]', props: ["backgroundColor", "color", "fontSize", "fontWeight", "minHeight"] },
      { name: "choice, not chosen", design: '[aria-label="Logo background"] button[aria-pressed="false"]', built: '[aria-label="Logo background"] button[aria-pressed="false"]', props: ["backgroundColor", "color", "borderLeftColor", "borderLeftWidth"] },
      { name: "logo tips", design: "#logo ul", built: ".fp-logo-tips ul", props: ["fontSize", "lineHeight", "color", "paddingLeft", "rowGap"] },
      { name: "add video field", design: "#vid-url", built: "#vid-url", props: ["borderTopColor", "borderTopLeftRadius", "fontSize", "color", "minHeight", "paddingLeft"] },
      { name: "add video button", design: "#videos .btn", built: "#videos .btn", props: ["color", "minHeight", "fontSize", "fontWeight", "columnGap", "width"] },
      { name: "videos table", design: "#videos table", built: ".fp-videos", props: ["minWidth", "borderTopColor", "borderTopLeftRadius"] },
      { name: "table heading", design: "#videos thead th", built: ".fp-videos thead th", props: ["backgroundColor", "fontSize", "fontWeight", "letterSpacing", "textTransform", "color", "paddingTop", "paddingLeft"] },
      { name: "video picture", design: "#videos tbody img", built: ".fp-video img", props: ["width", "height", "borderTopLeftRadius", "objectFit"] },
      { name: "video name", design: "#videos tbody th span", built: ".fp-video-title", props: ["fontSize", "lineHeight", "fontWeight", "color"] },
      { name: "video source", design: "#videos tbody td:nth-child(2) span", built: ".fp-source", props: ["backgroundColor", "color", "fontSize", "fontWeight", "paddingLeft", "paddingTop", "borderTopLeftRadius"] },
      { name: "video link", design: "#videos tbody td:nth-child(3) div", built: ".fp-videos tbody td:nth-child(3) div", props: ["fontSize", "color", "wordBreak"] },
      { name: "shown in", design: "#videos tbody select", built: ".fp-select", props: ["minHeight", "paddingLeft", "borderTopColor", "borderTopLeftRadius", "fontSize", "color", "backgroundColor"] },
      { name: "remove button", design: "#videos .iconbtn", built: "#videos .iconbtn", props: ["width", "height", "color", "borderTopLeftRadius"] },
      // Each design shows a small snapshot above its name (the owner's addition), so a choice's size and spacing are its own; its border and radio are as drawn.
      { name: "template choices", design: "#templates fieldset", built: ".fp-templates", props: ["marginTop", "borderTopWidth", "paddingLeft"] },
      { name: "template, chosen", design: "#templates label:nth-of-type(2)", built: ".fp-template:nth-of-type(2)", props: ["borderTopColor", "borderTopWidth", "borderTopLeftRadius", "color"] },
      { name: "template, not chosen", design: "#templates label:nth-of-type(1)", built: ".fp-template:nth-of-type(1)", props: ["borderTopColor", "borderTopWidth"] },
      { name: "template radio", design: "#templates input", built: ".fp-template input", props: ["width", "height"] },
      { name: "chairs choice", design: '[aria-label="Chairs"]', built: '[aria-label="Chairs"]', props: ["borderTopColor", "borderTopLeftRadius", "width", "height"] },
      { name: "profiles link", design: '#templates a[href="#chairs"]', built: ".fp-arrow-link", props: ["fontSize", "fontWeight", "color", "minHeight", "marginTop", "columnGap", "textDecorationLine"] },
      { name: "feeds table", design: "#feeds table", built: ".fp-feeds", props: ["marginTop", "width"] },
      { name: "feed name", design: "#feeds tbody th div div:first-child", built: ".fp-feeds .row-title", props: ["fontSize", "fontWeight", "color"] },
      { name: "feed address", design: "#feeds tbody th div div:last-child", built: ".fp-feeds th .cell-text", props: ["fontSize", "color", "wordBreak"] },
      { name: "feed posts", design: "#feeds tbody td div", built: ".fp-feeds tbody td .cell-text", props: ["fontSize", "color"] },
      { name: "add feed field", design: "#feed-url", built: "#feed-url", props: ["minHeight", "borderTopColor", "fontSize", "width"] },
      { name: "posts to show", design: "#feed-count", built: "#feed-count", props: ["minHeight", "borderTopColor", "borderTopLeftRadius", "fontSize", "color", "width"] },
      { name: "banner picture", design: "#banner img", built: "img.fp-banner", props: ["width", "height", "marginTop", "borderTopLeftRadius", "borderTopColor", "opacity"] },
      { name: "banner link field", design: "#ban-link", built: "#ban-link", props: ["minHeight", "borderTopColor", "fontSize", "width"] },
    ];
    await expectToMatchDesign(page, browser, "Dashboard.dc.html", parts);

    // The same cards, switches and choices as the drawing, by name.
    await expect(page.getByRole("group", { name: "Logo background" }).getByRole("button")).toHaveText(["None", "White"]);
    await expect(page.getByRole("group", { name: "Chairs" }).getByRole("button")).toHaveText(["Single chair", "Co-chairs"]);
    await expect(page.getByRole("group", { name: "Article layout" }).getByRole("button")).toHaveText(["3 columns (default)", "2 columns"]);
    await expect(page.getByRole("group", { name: "Front page design" }).getByRole("radio")).toHaveCount(3);
    await expect(page.locator("#feed-count option")).toHaveText(["3", "6", "9"]);
    await expect(page.locator(".fp-videos tbody tr").first().locator("option")).toHaveText(["Hero", "Platform section", "Testimonials", "Group meeting"]);
    await expect(page.locator(".fp-videos thead th")).toHaveText(["Video", "Source", "Link", "Shown in", "Remove"]);
    await expect(page.locator(".fp-feeds thead th")).toHaveText(["Feed", "Posts", "Remove"]);
    await expect(page.locator(".fp-logo-tips li")).toHaveText([
      "Upload a PNG file with a transparent background.",
      "White or light artwork works best, because the header is dark. For a dark or color logo, set Logo background to White.",
      "Square to wide shapes fit: up to 4 times wider than tall.",
      "Make it at least 200 px tall so it stays sharp. It displays 48 px tall in the header.",
      "Trim empty space around the artwork, and keep the file under 1 MB.",
    ]);
    for (const text of [
      "Choose which sections appear on the front page. Drag to change the order.",
      "Shown in the page header and in the closing band. The CEO Advisory Group logo is the default.",
      "Choose White if your logo is dark or in color. It applies everywhere the logo appears.",
      "Add a video by link or embed code. YouTube and Vimeo are both supported.",
      "Articles on the front page come from the feeds below.",
      "An optional ad image shown under the member videos. Upload your own to replace it.",
      "JPG or PNG. 1114 × 627 px works best.",
    ]) {
      await expect(page.getByText(text, { exact: true })).toBeVisible();
    }
    await expect(page.getByLabel("Add a video")).toHaveAttribute("placeholder", "Paste a YouTube or Vimeo link, or an embed code");
    await expect(page.getByLabel("Add an RSS feed")).toHaveAttribute("placeholder", "https://example.com/feed.xml");
    await expect(page.getByLabel("Link when clicked")).toHaveAttribute("placeholder", "https://");
    expect(await drawnWith(page, ".page-title")).toEqual(["Open Sans"]);

    await expectAccessible(page);
    // The preview frame, with its strip, is accessible too.
    await page.goto(PREVIEW);
    await expectAccessible(page);
  });
});

/**
 * The public front pages on a phone, and at 390 pixels wide, as the tests
 * above leave them: clarence with its articles, delta published as
 * Midnight with a Modern draft.
 */
for (const width of [412, 390]) {
  test.describe(`at ${width} pixels wide`, () => {
    test.use(phoneAt(width));

    test("the Classic front page folds to one column with nothing cut off", async ({ page }) => {
      await page.goto(at("clarence-williams"));
      await expect(page.getByRole("heading", { level: 1, name: "CEO Advisory Group" })).toBeVisible();
      await expectNoSidewaysScroll(page);
      await expectWithinScreen(page, ".cl h1, .cl h2, .cl h3, .cl p, .cl img, .cl-cta, .cl-frame, .cl-post, .cl-hero-phone, .cl-quote, .cl-foot");

      // One column: the booking button sits under the chair's words, and the posts under one another.
      const bio = await page.locator(".cl-hero-bio").boundingBox();
      const button = await page.locator(".cl-cta-hero").boundingBox();
      expect(button!.y).toBeGreaterThan(bio!.y + bio!.height - 1);
      const posts = await page.locator(".cl-post").evaluateAll((items) => items.map((item) => item.getBoundingClientRect().left));
      expect(new Set(posts.map((left) => Math.round(left))).size).toBe(1);
      const videos = await page.locator(".cl-three .cl-frame").evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().left)));
      expect(new Set(videos).size).toBe(1);

      // The smaller pages fit too. (The booking page is checked in the preview: here it sends visitors on to the booking link.)
      for (const pathname of ["/contact", "/terms", "/privacy"]) {
        await page.goto(at("clarence-williams", pathname));
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expectNoSidewaysScroll(page);
        await expectWithinScreen(page, ".sp h1, .sp p, .sp-brand, .sp-foot");
      }
    });

    test("the Midnight front page folds to one column, with buttons big enough to tap", async ({ page }) => {
      await page.goto(at("delta"));
      await expect(page.locator(".mo")).toHaveAttribute("data-template", "midnight");
      await expectNoSidewaysScroll(page);
      await expectWithinScreen(page, ".mo h1, .mo h2, .mo h3, .mo p, .mo img, .mo-btn, .mo-trust, .mo-member, .mo-post, .mo-meeting-box, .mo-video-frame, .mo-foot");
      // The menu of page parts is for wide screens; the phone and booking button stay.
      await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
      await expect(page.locator(".mo-header").getByRole("link", { name: "Book a CEO Interview" })).toBeVisible();
      for (const button of await page.locator(".mo-btn, .mo-head-phone, .mo-meeting-phone, .mo-post-more").all()) {
        expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      const cards = await page.locator(".mo-member").evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().left)));
      expect(new Set(cards).size).toBe(1);
    });

    test("the Modern front page with co-chairs fits, in the preview of the draft", async ({ page }) => {
      await signIn(page, "dana@e2e.test");
      await open(page, "/dashboard/delta/front-page");
      const coChairs = page.getByRole("group", { name: "Chairs" }).getByRole("button", { name: "Co-chairs" });
      await coChairs.click();
      await expect(coChairs).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator(".fp-state")).toHaveAttribute("data-saving", "false");

      await page.goto("/preview/delta");
      await expect(page.locator(".mo")).toHaveAttribute("data-template", "modern");
      await expect(page.locator(".mo")).toHaveAttribute("data-co", "true");
      await expect(page.getByText("Preview of your draft.")).toBeVisible();
      await expectNoSidewaysScroll(page);
      await expectWithinScreen(page, ".preview-bar, .mo h1, .mo h2, .mo h3, .mo p, .mo img, .mo-btn, .mo-bubbles, .mo-who, .mo-chair, .mo-closing-who, .mo-foot");
      const cards = await page.locator(".mo-chair").evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().left)));
      expect(new Set(cards).size).toBe(1);

      await page.goto("/preview/delta/interview");
      await expect(page.getByRole("heading", { level: 1, name: "Start with a 15-minute call" })).toBeVisible();
      await expectNoSidewaysScroll(page);
      await expectWithinScreen(page, ".preview-bar, .sp h1, .sp p, .sp-brand, .sp-foot, .iv-steps li, .iv-card, .iv-input, .iv-button");

      await open(page, "/dashboard/delta/front-page");
      await page.getByRole("group", { name: "Chairs" }).getByRole("button", { name: "Single chair" }).click();
      await expect(page.locator(".fp-state")).toHaveAttribute("data-saving", "false");
    });
  });
}

test("the template choices fill their card, and every name fits inside its choice", async ({ page }) => {
  await signIn(page, "dana@e2e.test");
  for (const { width, across } of [
    { width: 1898, across: 3 },
    { width: 1440, across: 1 },
    { width: 390, across: 1 },
  ]) {
    await page.setViewportSize({ width, height: 900 });
    await open(page, SETTINGS);
    const seen = await page.locator(".fp-templates").evaluate((picker) => {
      const choices = [...picker.querySelectorAll(".fp-template")];
      const boxes = choices.map((choice) => choice.getBoundingClientRect());
      return {
        across: new Set(boxes.map((box) => Math.round(box.left))).size,
        spare: Math.round(picker.getBoundingClientRect().right - Math.max(...boxes.map((box) => box.right))),
        spilling: choices.filter((choice) => choice.scrollWidth > choice.clientWidth).length,
      };
    });
    expect(seen, `at ${width} pixels wide`).toEqual({ across, spare: 0, spilling: 0 });
  }
});
