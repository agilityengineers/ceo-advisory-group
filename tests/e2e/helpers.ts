import AxeBuilder from "@axe-core/playwright";
import { devices, expect, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { Pool } from "pg";
import { DESIGN_PORT, E2E_DATABASE_URL, E2E_PORT } from "../../playwright.config";

let pool: Pool | null = null;

/**
 * The browser tests' own database, for a test that must set up what it
 * needs without depending on another test having run first.
 */
export function e2eDb(): Pool {
  pool ??= new Pool({ connectionString: E2E_DATABASE_URL, max: 2 });
  return pool;
}

/** Signs in through the test sign-in as the given email address. */
export async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"));
}

export async function expectNotFound(page: Page, path: string) {
  const response = await page.goto(path);
  expect(response?.status(), `${path} should be "not found"`).toBe(404);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
}

/** The screens listed in the sidebar. The parts of the current page, listed beneath it, are left out. */
export function sidebarLinks(page: Page) {
  return page.getByRole("navigation", { name: "Dashboard" }).locator("a:not(.nav-part)").allTextContents();
}

/** Waits until the page has finished loading its scripts, so buttons respond. */
export async function ready(page: Page) {
  await page.waitForLoadState("networkidle");
}

export async function open(page: Page, path: string) {
  await page.goto(path);
  await ready(page);
}

/**
 * Clicks, then waits for the server to answer the action the click sent.
 * A message on screen is not enough: the same message may still be there
 * from the last time, while this change has not been stored yet.
 */
export async function answered(page: Page, click: () => Promise<void>) {
  const response = page.waitForResponse((r) => r.request().method() === "POST" && r.request().headers()["next-action"] !== undefined);
  await click();
  await response;
}

/** Says yes to every "Are you sure?" the page asks. */
export function acceptDialogs(page: Page) {
  page.on("dialog", (dialog) => void dialog.accept());
}

/**
 * Plays the chair at their domain host: adds a record to the pretend
 * public DNS that the stand-in services read (see fake-world.ts).
 */
export async function addDnsRecord(request: APIRequestContext, record: { type: "CNAME" | "TXT" | "A"; name: string; content: string }) {
  const response = await request.post("/api/test-services", { data: { action: "add-dns", ...record } });
  expect(response.ok()).toBe(true);
}

/** What the stand-in services were asked to do, and the mail they "sent". */
export async function fakeServices(request: APIRequestContext) {
  const response = await request.get("/api/test-services");
  return (await response.json()) as {
    dns: { type: string; name: string; content: string }[];
    sent: {
      via: string;
      keyLast4: string | null;
      from: string;
      fromName: string | null;
      replyTo: string | null;
      to: string;
      subject: string;
      text?: string;
      headers?: Record<string, string>;
    }[];
    calls: string[];
    slackPosts: { webhookLast4: string; text: string; blocks: unknown[] }[];
  };
}

/** Has the stand-in Slack refuse every post with one of Slack's error codes, or take them again with null. */
export async function slackRefuses(request: APIRequestContext, code: string | null) {
  const response = await request.post("/api/test-services", { data: { action: "slack-refuse", code } });
  expect(response.ok()).toBe(true);
}

/** Publishes a pretend RSS feed at an address, for the stand-in feed reader to find. */
export async function setFeed(request: APIRequestContext, url: string, body: string) {
  const response = await request.post("/api/test-services", { data: { action: "set-feed", url, body } });
  expect(response.ok()).toBe(true);
}

/** An RSS feed with the given posts. Text is escaped the way a real feed escapes it. */
export function rssFeed(title: string, posts: { title: string; date: string; excerpt: string; link: string; image?: string }[]): string {
  const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const items = posts
    .map(
      (post) =>
        `<item><title>${escape(post.title)}</title><link>${escape(post.link)}</link><pubDate>${post.date}</pubDate>` +
        `<description>${escape(post.excerpt)}</description>` +
        (post.image ? `<enclosure url="${escape(post.image)}" type="image/jpeg" length="1000"/>` : "") +
        `</item>`,
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${escape(title)}</title>${items}</channel></rss>`;
}

export async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (overflow <= 1) return;
  // Name what sticks out, leaving aside anything inside a part that scrolls by itself.
  const culprits = await page.evaluate(() => {
    const found: string[] = [];
    for (const element of document.querySelectorAll("body *")) {
      if (element.getBoundingClientRect().right <= window.innerWidth + 1) continue;
      let contained = false;
      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        if (["auto", "scroll", "hidden"].includes(getComputedStyle(parent).overflowX)) contained = true;
      }
      if (!contained) found.push(`${element.tagName.toLowerCase()}.${String(element.className).replace(/\s+/g, ".")}: ${(element.textContent ?? "").trim().slice(0, 40)}`);
    }
    return found.slice(0, 12);
  });
  expect(overflow, `the page itself must not scroll sideways. Sticking out:\n${culprits.join("\n")}`).toBeLessThanOrEqual(1);
}

const WCAG_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

export async function expectAccessible(page: Page) {
  // The accessibility checker bundles its own copy of the browser driver's
  // types; the page object itself is the same one.
  const options = { page } as unknown as ConstructorParameters<typeof AxeBuilder>[0];
  const results = await new AxeBuilder(options).withTags(WCAG_AA).analyze();
  const summary = results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`);
  expect(summary, summary.join("\n")).toEqual([]);
}

/**
 * The fonts the browser really drew an element's text with, as opposed to
 * what its CSS asks for: a missing font file would fall back silently.
 */
export async function drawnWith(page: Page, selector: string) {
  await page.evaluate(() => document.fonts.ready);
  const client = await page.context().newCDPSession(page);
  try {
    await client.send("DOM.enable");
    await client.send("CSS.enable");
    const { root } = await client.send("DOM.getDocument");
    const { nodeId } = await client.send("DOM.querySelector", { nodeId: root.nodeId, selector });
    const { fonts } = await client.send("CSS.getPlatformFontsForNode", { nodeId });
    return fonts.map((font) => (font.isCustomFont ? font.familyName : `${font.familyName} (a font on this machine)`));
  } finally {
    await client.detach();
  }
}

/** One part of a screen, found in the drawing and in the built page, and what to compare. */
export type DesignPart = { name: string; design: string; built: string; props: string[] };

async function measure(page: Page, parts: DesignPart[], side: "design" | "built") {
  return page.evaluate(
    ({ parts, side }) => {
      const out: Record<string, Record<string, string>> = {};
      for (const part of parts) {
        const element = document.querySelector(part[side]);
        if (!element) {
          out[part.name] = { missing: part[side] };
          continue;
        }
        const style = getComputedStyle(element);
        out[part.name] = Object.fromEntries(part.props.map((p) => [p, style[p as keyof CSSStyleDeclaration] as string]));
      }
      return out;
    },
    { parts, side },
  );
}

/**
 * The built screen against the drawing. Rather than compare pictures (the
 * drawing holds placeholder data), this measures the same parts in both
 * and requires the same colours, type and sizes.
 */
export async function expectToMatchDesign(
  page: Page,
  browser: Browser,
  designFile: string,
  parts: DesignPart[],
  /** Something that is on the drawing once it has finished rendering. */
  ready = "main h1",
  /** Puts the drawing into the state being compared, such as pressing one of its choices. */
  prepare?: (designPage: Page) => Promise<void>,
) {
  await page.evaluate(() => document.fonts.ready);
  const built = await measure(page, parts, "built");

  const designPage = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await designPage.goto(`http://localhost:${DESIGN_PORT}/${designFile}`);
  await designPage.waitForSelector(ready);
  await designPage.evaluate(() => document.fonts.ready);
  if (prepare) await prepare(designPage);
  const design = await measure(designPage, parts, "design");
  await designPage.close();

  expect(built).toEqual(design);
}

/**
 * A phone, as the phone tests use it (a Pixel 7), at a given width. For a
 * group of tests inside a file that runs on a wide screen.
 */
export function phoneAt(width: number) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- a group of tests cannot change the browser
  const { defaultBrowserType, ...pixel7 } = devices["Pixel 7"];
  return { ...pixel7, viewport: { width, height: 844 } };
}

/**
 * Every one of these is fully on the screen: nothing hangs off either
 * edge, where a template that hides its overflow would silently cut it.
 */
export async function expectWithinScreen(page: Page, selector: string) {
  const width = page.viewportSize()!.width;
  const boxes = await page.locator(selector).evaluateAll((elements) =>
    elements
      .filter((element) => (element as HTMLElement).offsetParent !== null)
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left, right: rect.right, what: element.tagName + "." + element.className };
      }),
  );
  expect(boxes.length, `nothing matched ${selector}`).toBeGreaterThan(0);
  for (const box of boxes) {
    expect(box.left, `${box.what} starts off screen`).toBeGreaterThanOrEqual(-1);
    expect(box.right, `${box.what} ends off screen`).toBeLessThanOrEqual(width + 1);
  }
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** A date as a suggested page address ends: "2027-01-19" is "january-2027". */
export function monthSlug(date: string): string {
  const [year, month] = date.split("-");
  return `${MONTHS[Number(month) - 1]}-${year}`;
}

/* ------------------------------------------------------------------ Chair Dashboard's own address */

/** Under localhost, which every browser finds on this machine and the development server trusts. */
const DASHBOARD_HOST = "chair-dashboard.localhost";
export const DASHBOARD_ADDRESS = `http://${DASHBOARD_HOST}:${E2E_PORT}`;

/** Gives Chair Dashboard a main address a browser can open here, connected. */
export async function connectDashboard() {
  await e2eDb().query("update dashboard_addresses set status = 'active', hostname = $1 where hostname = 'chair-dashboard.com'", [DASHBOARD_HOST]);
}

/**
 * Chair Dashboard with its landing page published as it starts, switched on
 * and connected, for a test that only reads the page. Give it back with
 * `resetDashboard`, so the tests of the screen find it as the platform makes it.
 */
export async function showDashboard(request: APIRequestContext) {
  await e2eDb().query("update dashboards set landing_draft = '{}', landing_published = '{}', enabled = true where key = 'chair'");
  await connectDashboard();
  // The app remembers the addresses for half a minute at most.
  const path = `http://localhost:${E2E_PORT}/`;
  await expect.poll(async () => (await request.get(path, { headers: { host: DASHBOARD_HOST } })).status(), { timeout: 45_000, intervals: [500] }).toBe(200);
}

export async function resetDashboard() {
  await e2eDb().query("update dashboard_addresses set hostname = 'chair-dashboard.com' where hostname = $1", [DASHBOARD_HOST]);
  await e2eDb().query("update dashboards set landing_draft = '{}', landing_published = null, landing_published_at = null, enabled = false, search_listed = false where key = 'chair'");
  await e2eDb().query("update dashboard_addresses set status = 'pending', cloudflare_hostname_id = null, records = '[]' where dashboard_id = (select id from dashboards where key = 'chair')");
}
