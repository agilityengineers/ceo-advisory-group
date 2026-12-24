import { expect, test, type Page } from "@playwright/test";
import { E2E_PORT } from "../../playwright.config";
import { e2eDb, expectAccessible, expectNoSidewaysScroll, expectNotFound, fakeServices, open, phoneAt, sidebarLinks, signIn } from "./helpers";

/**
 * Account levels, from the super admin's choice to what the chair and a
 * visitor then get. Not drawn: the screens are built from the shared
 * parts. The site is this file's own. Runs in order.
 */
test.describe.configure({ mode: "serial" });

const levels = (page: Page) => page.getByRole("region", { name: "Account levels", exact: true });
const levelOf = (page: Page) => levels(page).getByRole("combobox", { name: "Account level for nova.localhost" });

test.beforeAll(async () => {
  const db = e2eDb();
  const one = async (sql: string, values: unknown[]) => (await db.query(sql, values)).rows[0].id as string;
  const site = await one("insert into sites (slug, name) values ('nova', 'Nova CEO Group') returning id", []);
  await db.query("insert into site_email_settings (site_id) values ($1)", [site]);
  const user = await one("insert into users (email, first_name, last_name) values ('nora@e2e.test', 'Nora', 'Novak') returning id", []);
  const member = await one("insert into site_members (site_id, user_id, role) values ($1, $2, 'chair') returning id", [site, user]);
  await db.query("insert into chair_profiles (site_id, member_id, first_name, last_name) values ($1, $2, 'Nora', 'Novak')", [site, member]);
  await db.query("insert into chair_pages (site_id, member_id, mode, slug, story) values ($1, $2, 'own', 'nora-novak', 'Nora ran a company for twenty years.')", [site, member]);
});

/** What a visitor gets at the site's address, without following where it leads. */
async function visit(page: Page, path: string) {
  const response = await page.request.get(`http://localhost:${E2E_PORT}${path}`, { headers: { host: "nova.localhost" }, maxRedirects: 0 });
  return { status: response.status(), location: response.headers().location ?? null };
}

test("a site starts with everything, and the super admin makes it a free account", async ({ page }) => {
  await signIn(page, "owner@e2e.test");
  await open(page, "/admin/sites");
  await expect(levels(page).getByRole("columnheader")).toHaveText(["Chair site", "Account level", "What it has"]);
  await expect(levelOf(page)).toHaveValue("complimentary");
  await expect(levelOf(page).locator("option")).toHaveText(["Free", "Paid", "Complimentary"]);
  expect((await visit(page, "/")).status).toBe(200);

  await levelOf(page).selectOption({ label: "Free" });
  const row = levels(page).locator('[data-site="nova"]');
  await expect(row.getByRole("status")).toHaveText("Saved: Free.");
  await expect(row).toContainText("One page with its request form, and a short dashboard.");
  // Feature access says what a free account cannot have, in that site's column only.
  const access = page.getByRole("region", { name: "Feature access" }).getByRole("table");
  const column = (await access.getByRole("columnheader").allTextContents()).indexOf("nova.localhost");
  const cell = (feature: string) => access.getByRole("row", { name: new RegExp(`^${feature}`) }).getByRole("cell").nth(column - 1);
  await expect(cell("Front page and templates")).toHaveText("Not in Free");
  await expect(cell("Group meeting pages")).toHaveText("Not in Free");
  await expect(cell("Connect Slack")).toHaveText("Not in Free");
  await expect(cell("Guests & leads").getByRole("switch")).toBeChecked();
  await expectAccessible(page);
});

test("the free chair has a short dashboard, and can ask about upgrading", async ({ page }) => {
  await signIn(page, "nora@e2e.test");
  await page.waitForURL(/\/dashboard\/nova\/chair-page$/);
  expect(await sidebarLinks(page)).toEqual(["Profile & integrations", "Chair page", "Guests & leads", "Add-ons"]);
  for (const screen of ["front-page", "team", "meetings", "speakers"]) await expectNotFound(page, `/dashboard/nova/${screen}`);

  await open(page, "/dashboard/nova/profile");
  await expect(page.getByRole("heading", { name: "Your address" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "2. Domain", exact: true })).toHaveCount(0);
  await expectAccessible(page);
  await page.getByRole("link", { name: "Ask about upgrading on Add-ons" }).click();
  await page.waitForURL(/\/dashboard\/nova\/add-ons$/);

  const account = page.getByRole("region", { name: "Your account" });
  await expect(account).toContainText("You have a free account");
  await expect(account.locator(".ao-adds li")).toHaveCount(4);
  // With no plan on offer, no price is shown anywhere on the screen.
  await expect(page.locator("main")).not.toContainText(/\$|per month|pricing/i);
  await expectAccessible(page);
  await account.getByRole("button", { name: "Ask about upgrading" }).click();
  await expect(account.getByRole("status")).toHaveText("Sent. The CEO Advisory Group team will be in touch by email.");
  const { sent } = await fakeServices(page.request);
  expect(sent.find((mail) => mail.subject === "Nora Novak asked about upgrading")).toMatchObject({ to: "owner@e2e.test", replyTo: "nora@e2e.test" });
});

test("a visitor finds nothing at the name held for a free chair until their page has an address", async ({ page }) => {
  // Nora has no group yet, so her page has no address on the main site (free-pages.spec.ts follows one that has).
  for (const path of ["/", "/chair/nora-novak", "/meetings/any", "/events/any", "/trusted-advisors"]) expect((await visit(page, path)).status, path).toBe(404);
});

test.describe("on a phone", () => {
  test.use(phoneAt(390));
  test("the free chair's screens fit", async ({ page }) => {
    await signIn(page, "nora@e2e.test");
    for (const screen of ["add-ons", "profile"]) {
      await open(page, `/dashboard/nova/${screen}`);
      await expectNoSidewaysScroll(page);
      await expectAccessible(page);
    }
  });
});

test("moved up again, the chair has everything back", async ({ page }) => {
  await signIn(page, "owner@e2e.test");
  await open(page, "/admin/sites");
  await levelOf(page).selectOption({ label: "Paid" });
  await expect(levels(page).locator('[data-site="nova"]').getByRole("status")).toHaveText("Saved: Paid.");

  await signIn(page, "nora@e2e.test");
  await page.waitForURL(/\/dashboard\/nova\/front-page$/);
  expect(await sidebarLinks(page)).toEqual(expect.arrayContaining(["Front page", "Team & access", "Group meeting pages"]));
  await open(page, "/dashboard/nova/add-ons");
  await expect(page.getByRole("region", { name: "Your account" })).toHaveCount(0);
  await open(page, "/dashboard/nova/profile");
  await expect(page.getByRole("heading", { name: "2. Domain", exact: true })).toBeVisible();
});
