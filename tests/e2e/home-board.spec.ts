import { expect, test, type Page } from "@playwright/test";
import { E2E_PORT } from "../../playwright.config";
import { e2eDb, expectAccessible, expectNoSidewaysScroll, open, phoneAt, ready, signIn } from "./helpers";

/**
 * The home site: the super admin names the chair site whose board takes
 * what people ask on the general site, and a copy of each request sent
 * from a free chair's page. Not drawn: the tabs and the card are built
 * from the shared parts. The two sites are this file's own. Runs in order,
 * and puts the setting back when it is done.
 */
test.describe.configure({ mode: "serial" });

const MAIN = `http://main.localhost:${E2E_PORT}`;
const FREE = "/of/ga/savannah/chief-executive/rita-reed";
const tab = (page: Page, name: string) => page.getByRole("group", { name: "Whose people to show" }).getByRole("button", { name: new RegExp(`^${name}`) });

test.beforeAll(async () => {
  const db = e2eDb();
  const one = async (sql: string, values: unknown[]) => (await db.query(sql, values)).rows[0].id as string;
  const member = async (site: string, email: string, first: string, last: string) => {
    const user = await one("insert into users (email, first_name, last_name) values ($1, $2, $3) returning id", [email, first, last]);
    const made = await one("insert into site_members (site_id, user_id, role) values ($1, $2, 'chair') returning id", [site, user]);
    await db.query("insert into chair_profiles (site_id, member_id, first_name, last_name) values ($1, $2, $3, $4)", [site, made, first, last]);
    return made;
  };
  const home = await one("insert into sites (slug, name) values ('rowan', 'Rowan CEO Group') returning id", []);
  await db.query("insert into site_email_settings (site_id) values ($1)", [home]);
  await member(home, "ruth@e2e.test", "Ruth", "Rowan");
  const free = await one("insert into sites (slug, name, account_level) values ('reed', 'Reed CEO Group', 'free') returning id", []);
  await db.query("insert into site_email_settings (site_id) values ($1)", [free]);
  const rita = await member(free, "rita@e2e.test", "Rita", "Reed");
  await db.query("insert into chair_pages (site_id, member_id, mode, slug, story) values ($1, $2, 'own', 'rita-reed', 'Rita has chaired a group for ten years.')", [free, rita]);
  const group = await one("insert into groups (site_id, city, state, program_id) values ($1, 'Savannah', 'GA', 'ce') returning id", [free]);
  await db.query("insert into group_chairs (site_id, group_id, member_id) values ($1, $2, $3)", [free, group, rita]);
  await db.query("insert into free_page_addresses (site_id, member_id, path) values ($1, $2, 'ga/savannah/chief-executive/rita-reed')", [free, rita]);
});

// Other tests expect the main site to keep its own board.
test.afterAll(async () => {
  await e2eDb().query("update sites set is_home = false where is_home");
});

async function send(page: Page, who: { name: string; email: string }, place: boolean, button: string) {
  await page.getByLabel("Full name").fill(who.name);
  await page.getByLabel("Email").fill(who.email);
  await page.getByLabel("Mobile phone").fill("(404) 555-0142");
  await page.getByLabel("Company").fill("Visitor Works");
  await page.getByLabel("Title").fill("CEO");
  if (place) {
    await page.getByLabel("City").fill("Atlanta");
    await page.getByLabel("State").selectOption("GA");
  }
  await page.getByLabel("Number of employees").selectOption("51 to 200");
  await page.getByLabel("Annual revenue").selectOption("$5M to $20M");
  await page.getByLabel("I agree to be contacted about this call.").check();
  await page.getByRole("button", { name: button }).click();
  await expect(page.getByRole("status").filter({ hasText: "Request received" })).toBeVisible();
}

test("the super admin names the home site", async ({ page }) => {
  await signIn(page, "owner@e2e.test");
  await open(page, "/admin/sites");
  const card = page.getByRole("region", { name: "Requests with no chair" });
  await expect(card.getByLabel("Home site")).toHaveValue("");
  // A free account cannot be the home site, so it is not offered.
  await expect(card.getByLabel("Home site").locator("option", { hasText: "Reed CEO Group" })).toHaveCount(0);
  await card.getByLabel("Home site").selectOption({ label: "Rowan CEO Group (rowan.localhost)" });
  await expect(card.getByRole("status")).toHaveText("Saved. New requests with no chair go to Rowan CEO Group.");
  await expectAccessible(page);
});

test("a request on the general site, and one on a free chair's page", async ({ page }) => {
  await page.goto(`${MAIN}/interview`);
  await ready(page);
  await send(page, { name: "Gina General", email: "gina@general.test" }, true, "Send my request");

  await page.goto(`${MAIN}${FREE}/interview?from=chair`);
  await ready(page);
  // The form says who is given the request.
  await expect(page.getByText("Your request goes to Rita Reed and to CEO Advisory Group.")).toBeVisible();
  await expectAccessible(page);
  await send(page, { name: "Fred Free", email: "fred@free.test" }, false, "Continue to pick a time");

  const { rows } = await e2eDb().query("select s.slug, l.name, l.came_through from leads l join sites s on s.id = l.site_id where l.email in ('gina@general.test', 'fred@free.test') order by l.name, s.slug");
  expect(rows).toEqual([
    { slug: "reed", name: "Fred Free", came_through: "own" },
    { slug: "rowan", name: "Fred Free", came_through: "other_chair" },
    { slug: "rowan", name: "Gina General", came_through: "general" },
  ]);
});

test("the home site's board keeps the three kinds of people apart", async ({ page }) => {
  await signIn(page, "ruth@e2e.test");
  await open(page, "/dashboard/rowan/leads");
  await expect(tab(page, "Our group")).toHaveAttribute("aria-pressed", "true");
  await expect(tab(page, "Our group")).toHaveText("Our group 0");
  await expect(tab(page, "General site")).toHaveText("General site 1");
  await expect(tab(page, "Other chairs' pages")).toHaveText("Other chairs' pages 1");
  // Nobody from elsewhere is among the site's own people.
  await expect(page.getByRole("link", { name: /^Open / })).toHaveCount(0);

  await tab(page, "General site").click();
  await expect(page.getByRole("link", { name: "Open Gina General" })).toBeVisible();
  await expect(page.locator(".gl-card").filter({ hasText: "Gina General" })).toContainText("Atlanta, GA");
  await expect(page.getByRole("link", { name: "Open Fred Free" })).toHaveCount(0);
  await expectAccessible(page);

  await tab(page, "Other chairs' pages").click();
  const copies = page.getByRole("region", { name: "Requests to other chairs" });
  await expect(copies.getByRole("columnheader")).toHaveText(["Person", "Chair they asked", "Where the group meets", "Asked", "Open"]);
  const row = copies.getByRole("row", { name: /Fred Free/ });
  await expect(row).toContainText("Rita Reed");
  await expect(row).toContainText("Savannah, GA");
  await expectAccessible(page);
  await row.getByRole("button", { name: "Open Fred Free" }).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Fred Free" })).toBeVisible();

  // The free chair has the request on a board of their own, with no tabs.
  await signIn(page, "rita@e2e.test");
  await open(page, "/dashboard/reed/leads");
  await expect(page.getByRole("link", { name: "Open Fred Free" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Whose people to show" })).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use(phoneAt(390));
  test("the tabs and the list fit", async ({ page }) => {
    await signIn(page, "ruth@e2e.test");
    await open(page, "/dashboard/rowan/leads");
    await tab(page, "Other chairs' pages").click();
    await expect(page.getByRole("region", { name: "Requests to other chairs" })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectAccessible(page);
  });
});
