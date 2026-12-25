import { expect, test, type Page } from "@playwright/test";
import { DESIGN_PORT, E2E_PORT } from "../../playwright.config";
import { USUAL_TOP } from "../../src/features/dashboard-landing/settings";
import { answered, connectDashboard, DASHBOARD_ADDRESS, e2eDb, expectAccessible, expectNoSidewaysScroll, expectNotFound, expectToMatchDesign, expectWithinScreen, open, phoneAt, resetDashboard, showDashboard, signIn, type DesignPart } from "./helpers";

/**
 * A dashboard's landing page: the page itself beside its two drawings, and
 * the tab that edits it. Each test sets up the dashboard it needs.
 */
test.afterAll(resetDashboard);

const SCREEN = "/admin/dashboards/chair";
const card = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

/**
 * The addresses the page promises are the ones the platform gives. The
 * drawing says "app.your-domain.com", which no chair can have: a chair's
 * site is on their own domain, and the dashboard on the app's address.
 */
const TRUE_ADDRESSES: [selector: string, drawn: string, shown: string][] = [
  // Where the dashboard is opened: the app's own address, read from the platform's settings.
  ["section:nth-of-type(1)", "app.your-domain.com", `localhost:${E2E_PORT}`],
  // A chair starts free, and plans are chosen inside the dashboard: the drawing's "No pricing page" is no longer true.
  ["section:nth-of-type(1)", "No pricing page, no credit card.", "Free to start, no credit card."],
  ["#how", "app.your-domain.com", "your-domain.com"],
  // The ready-made address a chair's site starts on, under the platform's root domain.
  ["#domain", "app.ceo-advisory-group.com", "your-name.localhost"],
  ["#domain", "app.your-domain.com", "your-domain.com"],
  // The platform's own name at the foot of its own page.
  ["footer", "CEO Advisory Group | an Agility Engineers, LLC Platform", "Chair Dashboard | an Agility Engineers, LLC Platform"],
  ["#domain", "Your dashboard and your pages live on a subdomain of the domain you already own.", "Your site, your meeting pages and your events live on the domain you already own."],
];

async function withTrueAddresses(drawing: Page) {
  const missing = await drawing.evaluate((changes) => {
    const left: string[] = [];
    for (const [selector, drawn, shown] of changes) {
      const walker = document.createTreeWalker(document.querySelector(selector)!, NodeFilter.SHOW_TEXT);
      let done = false;
      for (let node = walker.nextNode(); node && !done; node = walker.nextNode()) {
        const text = node.textContent!.replace(/\s+/g, " ");
        if (!text.includes(drawn)) continue;
        node.textContent = text.replace(drawn, shown);
        done = true;
      }
      if (!done) left.push(`${selector}: ${drawn}`);
    }
    return left;
  }, TRUE_ADDRESSES);
  expect(missing).toEqual([]);
}

/** Every line of text on the page: its words, its type and colour, and where it stands. */
async function lines(page: Page): Promise<string[]> {
  await page.evaluate(() => document.fonts.ready);
  return page.evaluate(() => {
    const found: string[] = [];
    // React sends a sentence with a name in it as several pieces; the drawing has it as one.
    for (const element of document.querySelectorAll("body *")) {
      for (const node of [...element.childNodes]) if (node.nodeType === Node.COMMENT_NODE) node.remove();
      element.normalize();
    }
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = (node.textContent ?? "").replace(/\s+/g, " ").trim();
      const element = node.parentElement!;
      if (!text || element.closest("script, style, .sr-only")) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rect = range.getBoundingClientRect();
      if (!rect.width) continue;
      const style = getComputedStyle(element);
      const place = [rect.left, rect.top + window.scrollY, rect.width, rect.height].map((value) => Math.round(value)).join(" ");
      found.push(`${text} | ${place} | ${style.fontSize} ${style.fontWeight} ${style.color}`);
    }
    return found;
  });
}

test("every line of the page stands where it is drawn, in the size and color drawn", async ({ page, browser, request }) => {
  await showDashboard(request);
  await page.goto(`${DASHBOARD_ADDRESS}/`);
  await expect(page).toHaveTitle("Chair Dashboard: build your authority and grow your group");
  const built = await lines(page);

  const drawing = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await drawing.goto(`http://localhost:${DESIGN_PORT}/DashboardLanding.dc.html`);
  await drawing.waitForSelector("h1");
  // The drawing wraps the dashboard's name in a tag of its own, inside its sentence.
  await drawing.locator("#suite p").nth(1).evaluate((sentence) => (sentence.textContent = sentence.textContent));
  await withTrueAddresses(drawing);
  const drawn = await lines(drawing);
  // The suite's names and words come from Add-ons: from there on, places differ. The form is checked on its own (dashboard-invitation.spec.ts).
  const upTo = (all: string[]) => all.slice(0, all.findIndex((line) => line.startsWith("The Authority Desk |")));
  expect(upTo(drawn).length).toBeGreaterThan(70);
  expect(upTo(built)).toEqual(upTo(drawn));

  const box = ["width", "height"];
  const parts: DesignPart[] = [
    { name: "hero", design: "section:nth-of-type(1)", built: ".dl-hero", props: ["backgroundColor", "color", ...box] },
    { name: "logo", design: "header img", built: ".dl-head img", props: box },
    { name: "header line", design: "header", built: ".dl-head", props: ["borderBottomColor", "borderBottomWidth", "paddingTop", ...box] },
    { name: "request button in the header", design: 'header a.btn', built: ".dl-head .dl-btn", props: ["backgroundColor", "color", "fontSize", "borderTopLeftRadius", ...box] },
    { name: "features", design: "#features", built: "#features", props: ["paddingTop", "paddingBottom", ...box] },
    { name: "feature card", design: "#features .card", built: "#features .dl-card", props: ["backgroundColor", "borderTopColor", "borderTopLeftRadius", "paddingTop", ...box] },
    { name: "feature icon", design: "#features .ic", built: "#features .dl-icon", props: ["backgroundColor", "color", "borderTopLeftRadius", ...box] },
    { name: "how", design: "#how", built: "#how", props: ["backgroundColor", "borderTopColor", "borderBottomWidth", ...box] },
    { name: "domain", design: "#domain", built: "#domain", props: ["backgroundColor", "color", ...box] },
    { name: "suite", design: "#suite", built: "#suite", props: ["paddingTop", "width"] },
    { name: "a step", design: "#suite li", built: "#suite li", props: ["backgroundColor", "borderTopColor", "borderTopLeftRadius", "paddingTop", "paddingLeft", "gap", "width"] },
    { name: "this step", design: "#suite li:nth-child(2)", built: "#suite li:nth-child(2)", props: ["backgroundColor", "borderTopColor", "color", "width"] },
    { name: "a step's name", design: "#suite li h3", built: "#suite li h3", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
    { name: "a step's words", design: "#suite li p", built: "#suite li p", props: ["fontSize", "color", "lineHeight", "width"] },
    { name: "this step's name", design: "#suite li:nth-child(2) h3", built: "#suite li:nth-child(2) h3", props: ["fontSize", "fontWeight", "color"] },
    { name: "invitation heading", design: "#invite h2", built: "#invite h2", props: ["fontSize", "fontWeight", "color", "lineHeight", ...box] },
    { name: "invitation", design: "#invite", built: "#invite", props: ["paddingTop", "paddingBottom", "width"] },
    { name: "footer", design: "footer", built: "footer", props: ["backgroundColor", "color", "fontSize", "paddingTop", ...box] },
  ];
  await expectToMatchDesign(page, browser, "DashboardLanding.dc.html", parts, "h1");
  await expectAccessible(page);

  // What the page leads to, and that no search engine lists it until the super admin says so.
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveText(["What you get", "How it works", "Your domain", "The suite"]);
  await expect(page.getByRole("link", { name: "Sign in" }).first()).toHaveAttribute("href", `http://localhost:${E2E_PORT}/sign-in`);
  // Terms and Privacy are pages of this same address: nobody is sent to a site with another name to read them.
  await expect(page.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/terms");
  await expect(page.getByRole("link", { name: "Learn more about Smart Scheduler" })).toHaveAttribute("href", "https://smart-scheduler.ai/");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  expect((await page.content()).toLowerCase()).not.toContain("vistage");
});

test("the tab, as drawn", async ({ page, browser }) => {
  await resetDashboard();
  await signIn(page, "owner@e2e.test");
  await open(page, SCREEN);
  for (const words of [
    "You are editing a draft. Visitors see nothing new until you press Publish changes.",
    "The same three boxes as Hero wording on Front page. A box left empty keeps the usual wording.",
    "Switch a section off to leave it out, and use the arrows to move it, as on Front page.",
    "Solid color now. Switch on to show the picture.",
    'This dashboard. Marked "You are here".',
  ]) {
    await expect(page.getByText(words).first()).toBeVisible();
  }
  await expect(card(page, "Sections").locator(".row-title")).toHaveText(["What you get", "How it works", "Your domain", "The suite", "Ask for your invitation"]);
  await expect(card(page, "The suite").locator(".row-title")).toHaveText(["The Authority Desk", "Chair Dashboard", "Call Flow Tracker", "Smart Scheduler", "Premium Leads", "Insta Newsletter"]);

  const box = ["width", "height"];
  const section = (title: string) => `[data-card="${title}"]`;
  const row = ["paddingTop", "paddingLeft", "gap", "borderTopColor", "borderTopLeftRadius", "width"];
  const parts: DesignPart[] = [
    { name: "tab", design: '[data-part="tab"]', built: ".db-tab", props: ["backgroundColor", "color", "fontSize", "fontWeight", "minHeight", "paddingLeft", "borderTopLeftRadius", "height"] },
    { name: "draft bar", design: '[data-part="draft"]', built: ".db-draft", props: ["backgroundColor", "borderTopColor", "color", "fontSize", "borderTopLeftRadius", "paddingTop", "paddingLeft", ...box] },
    { name: "Publish changes", design: '[data-part="draft"] .btn:last-child', built: ".db-draft .btn-primary", props: ["backgroundColor", "color", ...box] },
    { name: "top card", design: section("Top of the page"), built: 'section[aria-labelledby="db-top"]', props: ["marginTop", "paddingTop", "width"] },
    { name: "small heading box", design: `${section("Top of the page")} input`, built: "#db-top-label", props: ["fontSize", ...box] },
    { name: "paragraph box", design: `${section("Top of the page")} textarea`, built: "#db-top-intro", props: ["fontSize", "width"] },
    { name: "search card", design: section("Search engines"), built: 'section[aria-labelledby="db-search"]', props: ["marginTop", "paddingTop", "width"] },
    { name: "page title box", design: `${section("Search engines")} input`, built: "#db-search-title", props: ["fontSize", ...box] },
    { name: "listed under box", design: `${section("Search engines")} input[readonly]`, built: "#db-search-address", props: ["backgroundColor", "fontSize", "color", ...box] },
    { name: "description box", design: `${section("Search engines")} textarea`, built: "#db-search-description", props: ["fontSize", "width"] },
    { name: "listing row", design: `${section("Search engines")} li`, built: 'section[aria-labelledby="db-search"] li', props: row },
    { name: "shared picture row", design: `${section("Search engines")} li:nth-child(2)`, built: 'section[aria-labelledby="db-search"] li:nth-child(2)', props: row },
    { name: "a section's row", design: `${section("Sections")} .row`, built: 'section[aria-labelledby="db-sections"] .db-row', props: row },
    { name: "a section's name", design: `${section("Sections")} .rt`, built: 'section[aria-labelledby="db-sections"] .row-title', props: ["fontSize", "fontWeight", "color"] },
    { name: "a section's note", design: `${section("Sections")} .rs`, built: 'section[aria-labelledby="db-sections"] .row-note', props: ["fontSize", "color", "lineHeight"] },
    { name: "a picture", design: `${section("Background pictures")} img`, built: 'section[aria-labelledby="db-pictures"] img', props: ["borderTopLeftRadius", "objectFit", ...box] },
    { name: "a step's number", design: `${section("The suite")} .num`, built: 'section[aria-labelledby="db-suite"] .db-number', props: ["backgroundColor", "color", "fontSize", "fontWeight", ...box] },
  ];
  await expectToMatchDesign(page, browser, "SuperAdminDashboards.dc.html", parts, "main h1", async (drawing) => {
    // The drawing names few of its parts, so they are marked by their words first.
    await drawing.evaluate(() => {
      for (const one of document.querySelectorAll<HTMLElement>("main section")) one.dataset.card = one.querySelector("h2")?.textContent?.trim();
      const publish = [...document.querySelectorAll<HTMLElement>("main .btn")].find((one) => one.textContent?.trim() === "Publish changes")!;
      publish.parentElement!.parentElement!.dataset.part = "draft";
      [...document.querySelectorAll<HTMLElement>("main a, main button, main span")].find((one) => one.textContent?.trim() === "Landing page" && one.closest("section") === null)!.dataset.part = "tab";
      const first = (title: string, find: (all: HTMLElement[]) => HTMLElement | undefined) => find([...document.querySelectorAll<HTMLElement>(`[data-card="${title}"] *`)]);
      first("Sections", (all) => all.find((one) => one.classList.contains("rt")))!.closest<HTMLElement>("li, div:has(> div > .rt)")!.classList.add("row");
      first("The suite", (all) => all.find((one) => one.children.length === 0 && one.textContent?.trim() === "1"))!.classList.add("num");
    });
  });
  await expectAccessible(page);
});

test("wording, sections, pictures and steps wait in the draft until Publish", async ({ page, context }) => {
  await resetDashboard();
  await connectDashboard();
  await signIn(page, "owner@e2e.test");
  await open(page, SCREEN);

  // Published and switched on, so what a visitor reads can be told from the draft.
  await answered(page, () => page.getByRole("button", { name: "Publish changes" }).click());
  await answered(page, () => page.getByRole("switch", { name: "Show this dashboard to visitors" }).click());
  await expect(page.locator('tr[data-dashboard="chair"]')).toContainText("Published");
  await expect(page.getByText("Everything here is published.")).toBeVisible();

  await page.getByLabel("Headline").fill("For Vistage chairs");
  await page.getByRole("button", { name: "Save wording", exact: true }).click();
  await expect(page.getByText("This page never names Vistage. Choose other words.")).toBeVisible();
  await page.getByLabel("Headline").fill("Fill every seat in your group.");
  await page.getByRole("button", { name: "Save wording", exact: true }).click();
  await expect(page.getByText("Wording saved to the draft.")).toBeVisible();

  const sections = card(page, "Sections");
  await answered(page, () => sections.getByRole("switch", { name: "What you get" }).click());
  const up = sections.getByRole("button", { name: "Move The suite up" });
  await up.focus();
  await answered(page, () => page.keyboard.press("Enter"));
  // The keyboard stays with the row that moved, and the move is said aloud.
  await expect(up).toBeFocused();
  await expect(sections.getByRole("status").filter({ hasText: "The suite moved to position 3 of 5." })).toHaveCount(1);
  await expect(sections.locator(".row-title")).toHaveText(["What you get", "How it works", "The suite", "Your domain", "Ask for your invitation"]);
  await expect(sections.getByRole("switch", { name: "Ask for your invitation" })).toHaveCount(0);

  const pictures = card(page, "Background pictures");
  await answered(page, () => pictures.getByRole("switch", { name: /Top of the page/ }).click());
  await pictures.getByLabel(/Picture file for Top of the page/).setInputFiles("public/front-page/platform-bg.jpg");
  await expect(page.getByText("Picture replaced in the draft.")).toBeVisible();
  await expect(pictures.locator("img").first()).toHaveAttribute("src", /^\/files\//);
  await answered(page, () => card(page, "The suite").getByRole("switch", { name: "Show Premium Leads" }).click());
  await expect(page.getByText("You are editing a draft.")).toBeVisible();

  // The preview has it all; a visitor has none of it.
  const preview = await context.newPage();
  await preview.goto("/preview/dashboard/chair");
  const visitor = await context.newPage();
  await visitor.goto(`${DASHBOARD_ADDRESS}/`);
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText(USUAL_TOP.heading);
  await expect(visitor.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveCount(4);
  await expect(preview.getByRole("heading", { level: 1 })).toHaveText("Fill every seat in your group.");
  await expect(preview.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveText(["How it works", "The suite", "Your domain"]);
  await expect(preview.getByRole("link", { name: "See what you get" })).toHaveCount(0);
  await expect(preview.getByRole("heading", { name: "Five steps, one connected flow" })).toBeVisible();
  expect(await preview.locator(".dl-hero").evaluate((hero) => getComputedStyle(hero).backgroundImage)).toMatch(/^linear-gradient\(rgba\(2, 42, 64, 0\.84\), rgba\(2, 42, 64, 0\.68\)\), url\("[^"]*\/files\//);
  await expect(preview.getByRole("link", { name: "Back to Dashboards" })).toHaveAttribute("href", SCREEN);

  // Words typed and not saved go out with Publish.
  await page.getByLabel("Small heading").fill("Open to chairs");
  await page.getByRole("button", { name: "Publish changes" }).click();
  await expect(page.getByText("Published. This is now what visitors see.")).toBeVisible();
  await preview.reload();
  await expect(preview.locator(".dl-badge")).toHaveText("Open to chairs");
  await visitor.reload();
  await expect(visitor.locator(".dl-badge")).toHaveText("Open to chairs");
  await expect(visitor.getByRole("heading", { level: 1 })).toHaveText("Fill every seat in your group.");

  await pictures.getByRole("button", { name: "Use the original picture for Top of the page" }).click();
  await expect(pictures.locator("img").first()).toHaveAttribute("src", "/front-page/hero-bg.jpg");
});

test("search engines: the words wait for Publish, and the switch lists one address", async ({ page, request }) => {
  await resetDashboard();
  await connectDashboard();
  await signIn(page, "owner@e2e.test");
  await open(page, SCREEN);
  const engines = card(page, "Search engines");
  const listed = engines.getByRole("switch", { name: "Let search engines list this page" });
  await expect(listed).toBeDisabled();
  await expect(engines.getByText("Off until you publish and the main address is connected. A draft is never listed.")).toBeVisible();
  await expect(engines.getByLabel("Page title")).toHaveValue("Chair Dashboard: build your authority and grow your group");
  await engines.getByLabel("Description").fill("For chairs of peer groups.");
  await engines.getByLabel("Picture file for shared links").setInputFiles("public/front-page/platform-bg.jpg");
  await expect(engines.getByText("Picture added to the draft.")).toBeVisible();
  // The words were typed and never saved: Publish takes them along.
  await answered(page, () => page.getByRole("button", { name: "Publish changes" }).click());
  await answered(page, () => page.getByRole("switch", { name: "Show this dashboard to visitors" }).click());
  await answered(page, () => listed.click());
  await expect(engines.getByText("On. Listed under chair-dashboard.localhost only.")).toBeVisible();
  await expectAccessible(page);

  await page.goto(`${DASHBOARD_ADDRESS}/`);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "index, follow");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", "For chairs of peer groups.");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /^http:\/\/chair-dashboard\.localhost\/?$/);
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /^http:\/\/chair-dashboard\.localhost\/files\//);
  const read = async (path: string) => (await request.get(`http://localhost:${E2E_PORT}${path}`, { headers: { host: "chair-dashboard.localhost" } })).text();
  expect(await read("/robots.txt")).toContain("Sitemap: http://chair-dashboard.localhost/sitemap.xml");
  // Under the name the Worker asks for it by, too.
  expect(await read("/robots-file")).toContain("Sitemap: http://chair-dashboard.localhost/sitemap.xml");
  // The app's own address may be read: its pages say for themselves that they are not to be listed.
  for (const path of ["/robots.txt", "/robots-file"]) {
    expect(await (await request.get(`http://localhost:${E2E_PORT}${path}`)).text(), path).toBe("User-agent: *\nAllow: /\n");
  }
  expect(await read("/sitemap.xml")).toContain("<loc>http://chair-dashboard.localhost/</loc>");
  await page.goto(`http://localhost:${E2E_PORT}/preview/dashboard/chair`);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
});

test("the pictures sit under the tints drawn", async ({ page, browser, request }) => {
  await showDashboard(request);
  const pictures = { backgrounds: { hero: { on: true }, domain: { on: true }, invite: { on: true } } };
  await e2eDb().query("update dashboards set landing_published = $1 where key = 'chair'", [JSON.stringify(pictures)]);
  await page.goto(`${DASHBOARD_ADDRESS}/`);
  const drawing = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await drawing.goto(`http://localhost:${DESIGN_PORT}/DashboardLandingPictures.dc.html`);
  await drawing.waitForSelector("h1");
  const look = (on: Page, selectors: string[]) =>
    on.evaluate((all) => all.map((one) => {
      const style = getComputedStyle(document.querySelector(one)!);
      return [style.backgroundImage.replace(/url\([^)]*\)/, "picture"), style.backgroundPosition, style.backgroundSize, style.backgroundRepeat];
    }), selectors);
  expect(await look(page, [".dl-hero", "#domain", ".dl-panel"])).toEqual(await look(drawing, [".bgi-hero", ".bgi-domain", ".bgi-invite"]));
  await expectAccessible(page);
});

test("a chair finds neither the tab nor the preview", async ({ page }) => {
  await signIn(page, "alice@e2e.test");
  await expectNotFound(page, "/preview/dashboard/chair");
});

test.describe("on a phone", () => {
  test.use(phoneAt(390));
  test("the page folds to one column with nothing cut off, and the tab fits", async ({ page, request }) => {
    await showDashboard(request);
    await page.goto(`${DASHBOARD_ADDRESS}/`);
    await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(page, ".dl h1, .dl h2, .dl h3, .dl p, .dl li, .dl a, .dl-mock, .dl-address");
    await signIn(page, "owner@e2e.test");
    await open(page, SCREEN);
    await expectNoSidewaysScroll(page);
    await expectAccessible(page);
  });
});
