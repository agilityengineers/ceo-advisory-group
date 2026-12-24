import { expect, test, type Page } from "@playwright/test";
import { E2E_PORT } from "../../playwright.config";
import { acceptDialogs, e2eDb, expectAccessible, expectNoSidewaysScroll, open, phoneAt, signIn } from "./helpers";

/**
 * Names under the main domain: one for a group, one for each chair's own
 * page, and the super admin moving a name to another site. There is no
 * drawing: the card is the More addresses card. The two sites are this
 * file's own. Runs in order; each test builds on the one before.
 */
test.describe.configure({ mode: "serial" });

const PROFILE = "/dashboard/pine/profile";
const card = (page: Page) => page.getByRole("region", { name: "More addresses", exact: true });
const row = (page: Page, name: string) => card(page).locator(`[data-address="${name}"]`);
const said = (page: Page) => card(page).getByRole("status");

test.beforeAll(async () => {
  const db = e2eDb();
  const one = async (sql: string, values: unknown[]) => (await db.query(sql, values)).rows[0].id as string;
  const site = await one("insert into sites (slug, name) values ('pine', 'Pine CEO Group') returning id", []);
  await db.query("insert into site_email_settings (site_id) values ($1)", [site]);
  for (const [email, first, role] of [["pia@e2e.test", "Pia", "chair"], ["paul@e2e.test", "Paul", "co_chair"]]) {
    const user = await one("insert into users (email, first_name, last_name) values ($1, $2, 'Park') returning id", [email, first]);
    const member = await one("insert into site_members (site_id, user_id, role) values ($1, $2, $3) returning id", [site, user, role]);
    await db.query("insert into chair_profiles (site_id, member_id, first_name, last_name) values ($1, $2, $3, 'Park')", [site, member, first]);
    await db.query("insert into chair_pages (site_id, member_id, mode, slug, story) values ($1, $2, 'own', $3, $4)", [site, member, `${first.toLowerCase()}-park`, `${first} ran a company for twenty years.`]);
  }
  const other = await one("insert into sites (slug, name) values ('poplar', 'Poplar CEO Group') returning id", []);
  await db.query("insert into site_email_settings (site_id) values ($1)", [other]);
});

/** What a visitor gets at an address, without following where it leads. A browser names the port, so this does too. */
async function visit(page: Page, host: string, path = "/") {
  const response = await page.request.get(`http://localhost:${E2E_PORT}${path}`, { headers: { host: `${host}:${E2E_PORT}` }, maxRedirects: 0 });
  return { status: response.status(), location: response.headers().location ?? null, html: await response.text() };
}

test("nothing of it shows until the super admin switches it on", async ({ page }) => {
  await signIn(page, "pia@e2e.test");
  await open(page, PROFILE);
  await expect(card(page)).toHaveCount(0);

  await signIn(page, "owner@e2e.test");
  await open(page, "/admin/sites");
  const toggle = page.getByRole("switch", { name: "Group and chair addresses for pine.localhost" });
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(toggle).not.toHaveAttribute("data-busy", "true");

  await signIn(page, "pia@e2e.test");
  await open(page, PROFILE);
  await expect(card(page).getByRole("heading", { name: "Names on localhost" })).toBeVisible();
  await expect(row(page, "pine.localhost")).toContainText("Main address");
});

test("a chair takes a name for the group and makes it the main address", async ({ page }) => {
  await signIn(page, "pia@e2e.test");
  await open(page, PROFILE);
  const box = card(page).getByLabel("A name for your group or city");
  // A name another site has, and a name the platform keeps, are refused in plain words.
  await box.fill("alpha");
  await box.press("Enter");
  await expect(said(page)).toHaveText("Another site already has that name. Try adding a word, such as your group type or your state.");
  await expect(card(page).getByRole("button", { name: "Add name" })).toBeEnabled();
  await box.fill("admin");
  await card(page).getByRole("button", { name: "Add name" }).click();
  await expect(said(page)).toHaveText("That name is reserved. Choose another.");

  await expect(card(page).getByRole("button", { name: "Add name" })).toBeEnabled();
  await box.fill("pinewood");
  await box.press("Enter");
  await expect(said(page)).toHaveText("Added. pinewood.localhost works now.");
  await expect(row(page, "pinewood.localhost")).toContainText("Connected");
  expect((await visit(page, "pinewood.localhost")).status).toBe(200);

  await row(page, "pinewood.localhost").getByRole("button", { name: "Make main: pinewood.localhost" }).click();
  await expect(said(page)).toHaveText("Your main address has changed. Your other domains keep working.");
  await expect(page.locator(".page-kicker")).toHaveText("pinewood.localhost");
  await expect(row(page, "pinewood.localhost")).toContainText("Main address");
  // Both addresses show the site, and name the group's as the real one.
  for (const host of ["pinewood.localhost", "pine.localhost"]) expect((await visit(page, host)).html, host).toContain('<link rel="canonical" href="http://pinewood.localhost"/>');
  await expectAccessible(page);
});

test("each chair's own name shows their own page, and every other page has one address", async ({ page }) => {
  await signIn(page, "pia@e2e.test");
  await open(page, PROFILE);
  // The platform offers each chair their name.
  await card(page).getByRole("button", { name: "Add paul-park.localhost for Paul Park's page" }).click();
  await expect(said(page)).toHaveText("Added. paul-park.localhost works now.");
  await expect(card(page).getByRole("combobox", { name: "What paul-park.localhost shows" })).toHaveValue(/.+/);
  await card(page).getByRole("button", { name: "Add pia-park.localhost for Pia Park's page" }).click();
  await expect(said(page)).toHaveText("Added. pia-park.localhost works now.");
  await expect(card(page).getByRole("button", { name: /for .* page$/ })).toHaveCount(0);

  const paul = await visit(page, "paul-park.localhost");
  expect(paul.html).toContain("Paul ran a company for twenty years.");
  expect(paul.html).toContain('<link rel="canonical" href="http://paul-park.localhost"/>');
  expect((await visit(page, "pia-park.localhost")).html).toContain("Pia ran a company for twenty years.");
  expect(await visit(page, "paul-park.localhost", "/contact")).toMatchObject({ status: 307, location: `http://pinewood.localhost:${E2E_PORT}/contact` });
  expect(await visit(page, "pinewood.localhost", "/chair/paul-park")).toMatchObject({ status: 307, location: expect.stringMatching(/^http:\/\/paul-park\.localhost(:\d+)?\/$/) });
  await expectAccessible(page);
});

test.describe("on a phone", () => {
  test.use(phoneAt(390));
  test("the card fits", async ({ page }) => {
    await signIn(page, "pia@e2e.test");
    await open(page, PROFILE);
    await expect(card(page)).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectAccessible(page);
  });
});

test("only the super admin moves a name to another site", async ({ page }) => {
  acceptDialogs(page);
  await signIn(page, "owner@e2e.test");
  await open(page, "/admin/sites");
  const names = page.getByRole("region", { name: "Names on localhost" });
  await expect(names.locator('[data-name="pinewood"]')).toContainText("Pine CEO Group");
  await expect(names.locator('[data-name="pinewood"]')).toContainText("The site's main address");
  await expect(names.locator('[data-name="paul-park"]')).toContainText("A chair's page");
  await expectAccessible(page);
  await names.getByRole("combobox", { name: "Move pinewood.localhost to" }).selectOption({ label: "Poplar CEO Group" });
  await names.getByRole("button", { name: "Move pinewood.localhost" }).click();
  await expect(names.getByRole("status")).toHaveText("Moved pinewood from Pine CEO Group to Poplar CEO Group.");
  await expect(names.locator('[data-name="pinewood"]')).toContainText("Poplar CEO Group");

  // The name shows the other site, and the site it left is at its starter address again.
  await expect.poll(async () => (await visit(page, "pinewood.localhost")).html.includes('href="http://poplar.localhost"'), { timeout: 45_000 }).toBe(true);
  await signIn(page, "pia@e2e.test");
  await open(page, PROFILE);
  await expect(page.locator(".page-kicker")).toHaveText("pine.localhost");
  await expect(row(page, "pinewood.localhost")).toHaveCount(0);
});

test("a chair lets a name go", async ({ page }) => {
  acceptDialogs(page);
  await signIn(page, "pia@e2e.test");
  await open(page, PROFILE);
  await row(page, "paul-park.localhost").getByRole("button", { name: "Remove paul-park.localhost" }).click();
  await expect(said(page)).toHaveText("Removed. That name no longer shows your site.");
  await expect(row(page, "paul-park.localhost")).toHaveCount(0);
  await expect.poll(async () => (await visit(page, "paul-park.localhost")).status, { timeout: 45_000 }).toBe(404);
});
