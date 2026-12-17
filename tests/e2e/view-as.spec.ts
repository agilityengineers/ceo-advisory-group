import { expect, test, type Page } from "@playwright/test";
import { answered, e2eDb, expectNotFound, open, ready, sidebarLinks, signIn } from "./helpers";

/**
 * People, and "View as": the super admin using the platform as another
 * person. Every check of what opens goes to the server by address.
 *
 * It works on a site of its own, victor (chair vera, assistant vic), made
 * here and touched by no other test. For a Trusted Advisor and a co-host
 * it only looks, through the people every-page-world.ts makes on zulu.
 */

async function ensureVictor() {
  const db = e2eDb();
  if ((await db.query(`select 1 from sites where slug = 'victor'`)).rows[0]) return;
  const site = (await db.query(`insert into sites (slug, name) values ('victor', 'Victor CEO Group') returning id`)).rows[0].id as string;
  await db.query(`insert into site_email_settings (site_id) values ($1)`, [site]);
  await db.query(`insert into ta_verifications (site_id) values ($1)`, [site]);
  for (const [email, first, last, role] of [
    ["vera@e2e.test", "Vera", "Chair", "chair"],
    ["vic@e2e.test", "Vic", "Assistant", "assistant"],
  ]) {
    const user = (await db.query(`insert into users (email, first_name, last_name) values ($1, $2, $3) returning id`, [email, first, last])).rows[0].id as string;
    await db.query(`insert into site_members (site_id, user_id, role) values ($1, $2, $3)`, [site, user, role]);
  }
}

test.beforeAll(ensureVictor);

const bar = (page: Page) => page.getByRole("complementary", { name: "View as" });

/** The super admin, on People, presses View as for one person. */
async function viewAs(page: Page, email: string, name: string) {
  await signIn(page, "owner@e2e.test");
  await open(page, "/admin/people");
  await page.getByLabel("Find a person").fill(email);
  await page.getByRole("button", { name: `View as ${name}` }).click();
  await expect(bar(page)).toBeVisible();
  await ready(page);
}

test("the super admin finds a person on People", async ({ page }) => {
  await signIn(page, "owner@e2e.test");
  await open(page, "/admin/people");
  await expect(page.getByRole("heading", { level: 1, name: "People" })).toBeVisible();
  expect(await sidebarLinks(page)).toEqual(["All chair sites", "Chair outreach", "Main site", "People"]);

  const table = page.getByRole("region", { name: "People" });
  // The super admin is not a person to view as.
  await expect(table.getByText("owner@e2e.test")).toHaveCount(0);
  await expect(table.getByRole("row", { name: /Vera Chair/ })).toContainText("Chair, Victor CEO Group");

  await page.getByLabel("Find a person").fill("vic@e2e");
  await expect(table.getByRole("row")).toHaveCount(2);
  await expect(table.getByRole("row", { name: /Vic Assistant/ })).toContainText("Assistant, Victor CEO Group");
  await expect(page.getByText(/^1 of \d+ people$/)).toBeVisible();

  await page.getByLabel("Find a person").fill("nobody at all");
  await expect(page.getByText("Nobody matches that.")).toBeVisible();
});

test("viewing as an assistant shows her screens, and opens nothing she cannot open", async ({ page }) => {
  await viewAs(page, "vic@e2e.test", "Vic Assistant");
  // Where she lands after signing in.
  await expect(page).toHaveURL(/\/dashboard\/victor\/meetings$/);
  await expect(bar(page)).toContainText("You are viewing as Vic Assistant (vic@e2e.test)");
  expect(await sidebarLinks(page)).toEqual(["Group meeting pages", "Guests & leads"]);
  await expect(page.locator(".dash-who")).toContainText("Viewing as");
  await expect(page.locator(".dash-who")).toContainText("Vic Assistant · Assistant");

  // The token is out of reach of scripts.
  const cookie = (await page.context().cookies()).find((item) => item.name === "cag_view_as");
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Lax", path: "/" });

  // Her other screens, another site, and the super admin's own screens: all "not found", with the bar still there.
  for (const path of ["/dashboard/victor/profile", "/dashboard/victor/team", "/dashboard/alpha/meetings", "/admin/sites", "/admin/people"]) {
    await expectNotFound(page, path);
    await expect(bar(page)).toBeVisible();
  }

  // Stop, pressed on a "not found" page at the very address it goes back to: People opens all the same.
  await ready(page);
  await page.getByRole("button", { name: "Stop viewing as Vic Assistant" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "People" })).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/people$/);
  await expect(bar(page)).toHaveCount(0);
  await expect(page.locator(".dash-who")).toContainText("Signed in as");
  const response = await page.goto("/dashboard/alpha/meetings");
  expect(response?.status()).toBe(200);
});

test("what the super admin changes as a chair is saved for the chair, and recorded under both names", async ({ page }) => {
  await viewAs(page, "vera@e2e.test", "Vera Chair");
  // A chair whose profile has no name yet starts on Profile & integrations.
  await expect(page).toHaveURL(/\/dashboard\/victor\/profile$/);
  await expect(page.locator(".dash-who")).toContainText("Vera Chair · Chair");

  // Her sign-in is hers: the buttons would open the account of whoever is really signed in.
  const signInCard = page.locator("section", { has: page.getByRole("heading", { name: "Sign-in" }) });
  await expect(signInCard).toContainText("vera@e2e.test");
  await expect(signInCard).toContainText("Only they can change their email or password");
  await expect(signInCard.getByRole("button")).toHaveCount(0);

  await page.getByLabel("First name").fill("Vera");
  await page.getByLabel("Last name").fill("Chair");
  await answered(page, () => page.getByRole("button", { name: "Save changes" }).click());
  await expect(page.getByText("Saved.")).toBeVisible();

  const { rows } = await e2eDb().query(
    `select actor.email as actor, admin.email as admin
       from audit_log log
       join sites site on site.id = log.site_id
       left join users actor on actor.id = log.actor_user_id
       left join users admin on admin.id = log.impersonator_user_id
      where site.slug = 'victor' and log.action = 'profile.saved'
      order by log.id desc limit 1`,
  );
  expect(rows[0]).toEqual({ actor: "vera@e2e.test", admin: "owner@e2e.test" });

  const started = await e2eDb().query(
    `select actor.email as actor, target.email as target, log.impersonator_user_id
       from audit_log log
       join users actor on actor.id = log.actor_user_id
       join users target on target.id::text = log.target_id
      where log.action = 'view_as.started'
      order by log.id desc limit 1`,
  );
  expect(started.rows[0]).toEqual({ actor: "owner@e2e.test", target: "vera@e2e.test", impersonator_user_id: null });
});

test("viewing as a Trusted Advisor opens their own screen, and a co-host theirs", async ({ page }) => {
  // An advisor becomes a person the first time they sign in.
  await signIn(page, "abe@e2e.test");
  await expect(page).toHaveURL(/\/advisor\/zulu$/);

  await viewAs(page, "abe@e2e.test", "Abe Abbott");
  await expect(page).toHaveURL(/\/advisor\/zulu$/);
  await expect(page.getByRole("heading", { level: 1, name: "My profile" })).toBeVisible();
  await expect(bar(page)).toContainText("You are viewing as");
  // No dashboard of the site opens to an advisor, so none opens here.
  await expectNotFound(page, "/dashboard/zulu/front-page");
  await ready(page);
  await page.getByRole("button", { name: /^Stop viewing as/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "People" })).toBeVisible();
  await ready(page);

  await page.getByLabel("Find a person").fill("cora@e2e.test");
  await expect(page.getByRole("row", { name: /Cora Cohost/ })).toContainText("Event co-host, Zulu CEO Group");
  await page.getByRole("button", { name: "View as Cora Cohost" }).click();
  await page.waitForURL(/\/co-host$/);
  await expect(page.getByRole("heading", { level: 1, name: "Events you co-host" })).toBeVisible();
  await expect(bar(page)).toContainText("You are viewing as Cora Cohost (cora@e2e.test)");
});

test("a chair has no People screen", async ({ page }) => {
  await signIn(page, "vera@e2e.test");
  expect(await sidebarLinks(page)).not.toContain("People");
  await expectNotFound(page, "/admin/people");
  await expect(bar(page)).toHaveCount(0);
});

test("signing out ends it", async ({ page }) => {
  await viewAs(page, "vic@e2e.test", "Vic Assistant");
  // From the keyboard: in development the framework's own badge sits over this corner of the window.
  await page.locator(".dash-who").getByRole("button", { name: "Sign out" }).focus();
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/sign-in$/);
  expect((await page.context().cookies()).map((item) => item.name)).not.toContain("cag_view_as");

  // Signed in again without clearing anything: the super admin is themselves.
  await page.getByLabel("Email").fill("owner@e2e.test");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/admin\/sites$/);
  await expect(bar(page)).toHaveCount(0);
});
