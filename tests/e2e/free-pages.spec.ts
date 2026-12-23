import { expect, test, type Page } from "@playwright/test";
import { E2E_PORT } from "../../playwright.config";
import { e2eDb, expectAccessible, expectNoSidewaysScroll, open, phoneAt, ready, signIn } from "./helpers";

/**
 * A free chair's page, at its address on the main site, from the chair's
 * own screen to a visitor's request. Not drawn: the page is the chair
 * page, and the address card is built from the shared parts. The site is
 * this file's own. Runs in order.
 */
test.describe.configure({ mode: "serial" });

const MAIN = `http://main.localhost:${E2E_PORT}`;
const PAGE = "/of/ga/alpharetta/chief-executive/olive-orr";
const address = (page: Page) => page.getByRole("region", { name: "Page address", exact: true });

test.beforeAll(async () => {
  const db = e2eDb();
  const one = async (sql: string, values: unknown[]) => (await db.query(sql, values)).rows[0].id as string;
  const site = await one("insert into sites (slug, name, account_level) values ('orion', 'Orion CEO Group', 'free') returning id", []);
  await db.query("insert into site_email_settings (site_id) values ($1)", [site]);
  const user = await one("insert into users (email, first_name, last_name) values ('olive@e2e.test', 'Olive', 'Orr') returning id", []);
  const member = await one("insert into site_members (site_id, user_id, role) values ($1, $2, 'chair') returning id", [site, user]);
  await db.query("insert into chair_profiles (site_id, member_id, first_name, last_name, short_bio) values ($1, $2, 'Olive', 'Orr', 'Olive chairs a group of chief executives.')", [site, member]);
});

/** What a visitor gets at an address, without following where it leads. A browser names the port, so this does too. */
async function visit(page: Page, host: string, path: string) {
  const response = await page.request.get(`http://localhost:${E2E_PORT}${path}`, { headers: { host: `${host}:${E2E_PORT}` }, maxRedirects: 0 });
  return { status: response.status(), location: response.headers().location ?? null, html: await response.text() };
}

test("the chair is told what their page needs, then given its address", async ({ page }) => {
  await signIn(page, "olive@e2e.test");
  await open(page, "/dashboard/orion/chair-page");
  await expect(page.locator(".page-kicker")).toHaveText("main.localhost");
  await expect(address(page)).toContainText("Your page has no address yet. Add a group with its city and state under Groups you chair, below.");
  // Until then the name held for her shows nothing.
  expect((await visit(page, "orion.localhost", "/")).status).toBe(404);

  await page.getByRole("button", { name: "Add a group" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("City").fill("Alpharetta");
  await dialog.getByLabel("State").fill("GA");
  await dialog.getByRole("button", { name: "Add group" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(address(page)).toContainText(`main.localhost${PAGE}`);
  await expect(address(page).getByRole("link", { name: "View page" })).toHaveAttribute("href", `${MAIN}${PAGE}`);
  await expectAccessible(page);
});

test("a visitor reads the page on the main site, with its own address for search engines", async ({ page }) => {
  await page.goto(`${MAIN}${PAGE}`);
  await expect(page.getByRole("heading", { level: 1, name: "Olive Orr" })).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `http://main.localhost${PAGE}`);
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute("content", `http://main.localhost${PAGE}`);
  await expect(page).toHaveTitle(/Olive Orr/);
  await expectAccessible(page);
  // It is on the main site's page list, and the name held for her leads here.
  expect((await visit(page, "main.localhost", "/sitemap.xml")).html).toContain(`<loc>http://main.localhost${PAGE}</loc>`);
  expect(await visit(page, "orion.localhost", "/anything")).toMatchObject({ status: 307, location: `http://main.localhost:${E2E_PORT}${PAGE}` });
  // Nothing on the main site's own front page names her.
  expect((await visit(page, "main.localhost", "/")).html).not.toContain("Olive Orr");
});

test("the request form is the page's own, and the request lands on the chair's board", async ({ page }) => {
  await page.goto(`${MAIN}${PAGE}`);
  await ready(page);
  // As drawn, the buttons at the top bring the closing section into view, and its button opens the form.
  await page.getByRole("link", { name: "Book a CEO interview" }).last().click();
  await page.waitForURL(`${MAIN}${PAGE}/interview?from=chair`);
  await ready(page);
  // A chair's form: no city and state, which only the main site's own form asks.
  await expect(page.getByLabel("City")).toHaveCount(0);
  await expectAccessible(page);
  await page.getByLabel("Full name").fill("Vic Visitor");
  await page.getByLabel("Email").fill("vic@visitor.test");
  await page.getByLabel("Mobile phone").fill("(404) 555-0142");
  await page.getByLabel("Company").fill("Visitor Works");
  await page.getByLabel("Title").fill("CEO");
  await page.getByLabel("Number of employees").selectOption("51 to 200");
  await page.getByLabel("Annual revenue").selectOption("$5M to $20M");
  await page.getByLabel("I agree to be contacted about this call.").check();
  // Olive has no booking link, so the visitor is thanked on her page's own address.
  await page.getByRole("button", { name: "Continue to pick a time" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Request received" })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(`${PAGE}/interview`);

  const { rows } = await e2eDb().query("select l.name, l.source, l.arrived_on, s.slug from leads l join sites s on s.id = l.site_id where l.email = 'vic@visitor.test'");
  expect(rows).toEqual([{ name: "Vic Visitor", source: "chair", arrived_on: "main.localhost", slug: "orion" }]);
  await signIn(page, "olive@e2e.test");
  await open(page, "/dashboard/orion/leads");
  await expect(page.getByRole("link", { name: "Open Vic Visitor" })).toBeVisible();
});

test.describe("on a phone", () => {
  test.use(phoneAt(390));
  test("the page, its form and the chair's screen fit", async ({ page }) => {
    for (const path of [PAGE, `${PAGE}/interview`]) {
      await page.goto(`${MAIN}${path}`);
      await expectNoSidewaysScroll(page);
      await expectAccessible(page);
    }
    await signIn(page, "olive@e2e.test");
    await open(page, "/dashboard/orion/chair-page");
    await expectNoSidewaysScroll(page);
  });
});

test("moved up, the old address leads for good to the chair's own; moved back, it is hers again", async ({ page }) => {
  await signIn(page, "owner@e2e.test");
  await open(page, "/admin/sites");
  await expect(page.locator('[data-site="orion"]').getByRole("combobox")).toHaveValue("free");
  await page.locator('[data-site="orion"]').getByRole("combobox").selectOption({ label: "Paid" });
  await expect(page.locator('[data-site="orion"]').getByRole("status")).toHaveText("Saved: Paid.");

  expect(await visit(page, "main.localhost", PAGE)).toMatchObject({ status: 308, location: expect.stringMatching(/^http:\/\/orion\.localhost:\d+\/chair\/olive-orr$/) });
  await expect.poll(async () => (await visit(page, "orion.localhost", "/chair/olive-orr")).status, { timeout: 45_000 }).toBe(200);
  expect((await visit(page, "main.localhost", "/sitemap.xml")).html).not.toContain("olive-orr");

  await page.locator('[data-site="orion"]').getByRole("combobox").selectOption({ label: "Free" });
  await expect(page.locator('[data-site="orion"]').getByRole("status")).toHaveText("Saved: Free.");
  expect((await visit(page, "main.localhost", PAGE)).status).toBe(200);
});
