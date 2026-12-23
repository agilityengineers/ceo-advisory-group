import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { E2E_PORT } from "../../playwright.config";
import { acceptDialogs, e2eDb, expectAccessible, expectNoSidewaysScroll, open, phoneAt, sidebarLinks, signIn } from "./helpers";

/**
 * Area pages: the super admin makes a page for a place, puts chairs on it
 * in order and publishes it; a visitor finds the chairs there. Not drawn:
 * the screens are built from the shared parts. The two chairs' sites are
 * this file's own. Runs in order, and takes away what it made.
 */
test.describe.configure({ mode: "serial" });

const MAIN = `http://main.localhost:${E2E_PORT}`;
const AREA = "/of/ga/augusta";
const card = (page: Page) => page.locator('[data-area="ga/augusta"]');

test.beforeAll(async () => {
  const db = e2eDb();
  const one = async (sql: string, values: unknown[]) => (await db.query(sql, values)).rows[0].id as string;
  for (const [slug, name, level, email, first, last] of [
    ["sage", "Sage CEO Group", "complimentary", "sam@e2e.test", "Sam", "Sage"],
    ["slate", "Slate CEO Group", "free", "sky@e2e.test", "Sky", "Slate"],
  ]) {
    const site = await one("insert into sites (slug, name, account_level) values ($1, $2, $3) returning id", [slug, name, level]);
    await db.query("insert into site_email_settings (site_id) values ($1)", [site]);
    const user = await one("insert into users (email, first_name, last_name) values ($1, $2, $3) returning id", [email, first, last]);
    const member = await one("insert into site_members (site_id, user_id, role) values ($1, $2, 'chair') returning id", [site, user]);
    await db.query("insert into chair_profiles (site_id, member_id, first_name, last_name, title, city_state, short_bio) values ($1, $2, $3, $4, 'Vistage Chair', 'Augusta, GA', $5)", [site, member, first, last, `${first} has chaired a group for ten years.`]);
    await db.query("insert into chair_pages (site_id, member_id, mode, slug, story) values ($1, $2, 'own', $3, $4)", [site, member, `${first}-${last}`.toLowerCase(), `${first} ran a company for twenty years.`]);
    if (level === "free") {
      const group = await one("insert into groups (site_id, city, state, program_id) values ($1, 'Augusta', 'GA', 'ce') returning id", [site]);
      await db.query("insert into group_chairs (site_id, group_id, member_id) values ($1, $2, $3)", [site, group, member]);
      await db.query("insert into free_page_addresses (site_id, member_id, path) values ($1, $2, 'ga/augusta/chief-executive/sky-slate')", [site, member]);
    }
  }
});

// Other tests expect the main site's front page as drawn, with no links to area pages.
test.afterAll(async () => {
  const db = e2eDb();
  await db.query("delete from area_pages where path like 'ga/augusta%'");
  await db.query("delete from site_features where feature_key = 'area_links'");
});

async function visit(page: Page, path: string) {
  const response = await page.request.get(`http://localhost:${E2E_PORT}${path}`, { headers: { host: `main.localhost:${E2E_PORT}` }, maxRedirects: 0 });
  return { status: response.status(), html: await response.text() };
}

test("the super admin makes an area page, puts chairs on it in order, and publishes it", async ({ page }) => {
  await signIn(page, "owner@e2e.test");
  await open(page, "/admin/areas");
  expect(await sidebarLinks(page)).toContain("Areas");
  await expect(page.getByRole("heading", { level: 1, name: "Areas" })).toBeVisible();

  const add = page.getByRole("region", { name: "Add an area" });
  await add.getByRole("button", { name: "Add area" }).click();
  await expect(add.getByRole("alert")).toContainText("Choose a state.");
  await add.getByLabel("State").selectOption({ label: "Georgia" });
  await add.getByLabel("City").fill("Augusta");
  await add.getByRole("button", { name: "Add area" }).click();
  await expect(add.getByRole("status")).toHaveText("Added. Put chairs on CEO peer groups in Augusta, Georgia, then publish it.");
  await expect(card(page)).toContainText("Not published");
  await expect(card(page)).toContainText("main.localhost/of/ga/augusta");
  // Nobody is on it by itself, and it cannot be published empty.
  await expect(card(page)).toContainText("Nobody yet. Add a chair below.");
  expect((await visit(page, AREA)).status).toBe(404);
  await card(page).getByLabel("Published: visitors can open this page").check();
  await card(page).getByRole("button", { name: "Save" }).click();
  await expect(card(page).getByRole("alert")).toHaveText("Put at least one chair on the page before you publish it.");

  for (const name of ["Sky Slate", "Sam Sage"]) {
    const choice = await card(page).getByLabel("Add a chair").locator("option", { hasText: name }).getAttribute("value");
    await card(page).getByLabel("Add a chair").selectOption(choice!);
    await card(page).getByRole("button", { name: "Add to page" }).click();
  }
  await expect(card(page).getByRole("listitem")).toContainText(["Sky Slate", "Sam Sage"]);
  await expect(card(page).getByRole("listitem").first()).toContainText("Free account");
  await card(page).getByRole("button", { name: "Move up: Sam Sage" }).click();
  await expect(card(page).getByRole("listitem")).toContainText(["Sam Sage", "Sky Slate"]);
  await card(page).getByLabel("Opening").fill("Meet the chairs who lead peer groups in Augusta.");
  await expectAccessible(page);
  await card(page).getByRole("button", { name: "Save" }).click();
  await expect(card(page).getByRole("status")).toHaveText("Saved. Visitors see it now.");
  await expect(card(page)).toContainText("Published");
});

test("a visitor finds the chairs of the area, each leading to their own page", async ({ page }) => {
  await page.goto(`${MAIN}${AREA}`);
  await expect(page.getByRole("heading", { level: 1, name: "CEO peer groups in Augusta, Georgia" })).toBeVisible();
  await expect(page.getByText("Meet the chairs who lead peer groups in Augusta.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Sam Sage", "Sky Slate"]);
  // A chair with a site of their own is on it; a free chair's page is on this site.
  await expect(page.getByRole("link", { name: "Sam Sage", exact: true })).toHaveAttribute("href", `http://sage.localhost:${E2E_PORT}/chair/sam-sage`);
  await expect(page.getByRole("link", { name: "Sky Slate", exact: true })).toHaveAttribute("href", "/of/ga/augusta/chief-executive/sky-slate");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `http://main.localhost${AREA}`);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", "Meet the chairs who lead peer groups in Augusta.");
  await expectAccessible(page);
  expect((await visit(page, "/sitemap.xml")).html).toContain(`<loc>http://main.localhost${AREA}</loc>`);
  await page.getByRole("link", { name: "Sky Slate", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Sky Slate" })).toBeVisible();
});

test("the main site's front page links to the area pages only with the switch on", async ({ page }) => {
  expect((await visit(page, "/")).html.includes("Groups by area")).toBe(false);
  await signIn(page, "owner@e2e.test");
  await open(page, "/admin/areas");
  const toggle = page.getByRole("switch", { name: "Link to the area pages from the main site's front page" });
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(toggle).not.toHaveAttribute("data-busy", "true");

  await page.goto(`${MAIN}/`);
  const areas = page.getByRole("region", { name: "Groups by area" });
  await expect(areas.getByRole("link", { name: "CEO peer groups in Augusta, Georgia" })).toHaveAttribute("href", AREA);
  // The section itself meets WCAG AA. The rest of this page is the drawn Classic front page, which the walk checks.
  const checked = await new AxeBuilder({ page } as unknown as ConstructorParameters<typeof AxeBuilder>[0]).include(".cs-areas").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(checked.violations.map((violation) => violation.id)).toEqual([]);
  // Still no chair is named on the main site's own front page.
  await expect(page.locator("body")).not.toContainText("Sam Sage");
});

test.describe("on a phone", () => {
  test.use(phoneAt(390));
  test("the area page and the Areas screen fit", async ({ page }) => {
    await page.goto(`${MAIN}${AREA}`);
    await expectNoSidewaysScroll(page);
    await expectAccessible(page);
    await signIn(page, "owner@e2e.test");
    await open(page, "/admin/areas");
    await expectNoSidewaysScroll(page);
    await expectAccessible(page);
  });
});

test("unpublished or deleted, the address is not found, and nobody else can open the screen", async ({ page }) => {
  acceptDialogs(page);
  await signIn(page, "owner@e2e.test");
  await open(page, "/admin/areas");
  await card(page).getByLabel("Published: visitors can open this page").uncheck();
  await card(page).getByRole("button", { name: "Save" }).click();
  await expect(card(page).getByRole("status")).toHaveText("Saved. It is not published, so visitors do not see it.");
  expect((await visit(page, AREA)).status).toBe(404);
  // The front page links only to pages a visitor can open.
  expect((await visit(page, "/")).html.includes("CEO peer groups in Augusta")).toBe(false);
  await card(page).getByRole("button", { name: "Delete this page" }).click();
  await expect(card(page)).toHaveCount(0);

  await signIn(page, "sam@e2e.test");
  const response = await page.goto("/admin/areas");
  expect(response?.status()).toBe(404);
});
