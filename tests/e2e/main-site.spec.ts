import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_PORT } from "../../playwright.config";
import { answered, expectAccessible, fakeServices, open, sidebarLinks, signIn } from "./helpers";

/**
 * The platform's own site, on the main domain, end to end.
 *
 * Its front page names no chair. A visitor who wants one goes a step
 * further, to "Meet the chairs". A visitor who asks for a CEO interview
 * lands on the main site's board, where the super admin sends them to a
 * chair: they arrive on that chair's board and the chair is told.
 *
 * "main" is the main site (every-page-world.ts); "papa" is chair pam's
 * site, kept for these tests. Runs in order.
 */
test.describe.configure({ mode: "serial" });

const at = (slug: string, pathname = "/") => `http://${slug}.localhost:${E2E_PORT}${pathname}`;

async function visitor(browser: Browser, address: string): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, extraHTTPHeaders: { "x-forwarded-for": address } });
  return context.newPage();
}

async function listing(browser: Browser, on: boolean) {
  const admin = await browser.newContext();
  const owner = await admin.newPage();
  await signIn(owner, "owner@e2e.test");
  await open(owner, "/admin/sites");
  const feature = owner.getByRole("switch", { name: "Listed on the main site for papa.localhost" });
  if ((await feature.getAttribute("aria-checked")) !== String(on)) await answered(owner, () => feature.click());
  await expect(feature).toHaveAttribute("aria-checked", String(on));
  await expect(feature).not.toHaveAttribute("data-busy", "true");
  await admin.close();
}

test("the main site's front page names no chair, while a chair's own site still names its chair", async ({ browser }) => {
  const page = await visitor(browser, "198.51.100.61");
  await page.goto(at("main"));
  await expect(page).toHaveTitle("CEO Advisory Group");
  await expect(page.getByRole("heading", { level: 1, name: "CEO Advisory Group" })).toBeVisible();
  // It speaks for all chairs, in the words two chairs share.
  await expect(page.getByRole("heading", { level: 2, name: "Group Facilitators" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 3, name: "Vistage Chairs" })).toBeVisible();
  await expect(page.getByText(/^As Vistage Chairs, we bring together and facilitate/)).toBeVisible();

  // Nothing on it belongs to one chair: no phone number, no LinkedIn button, no chair page, nobody's Vistage page.
  const hero = page.locator('[data-section="hero"]');
  await expect(hero.locator('a[href^="tel:"]')).toHaveCount(0);
  await expect(page.locator('a[href^="tel:"]')).toHaveCount(0);
  await expect(page.locator('a[href*="linkedin.com"]')).toHaveCount(0);
  await expect(page.locator('a[href*="/chair/"]')).toHaveCount(0);
  await expect(page.locator('a[href*="calendly.com"]')).toHaveCount(0);
  await expect(page.getByRole("link", { name: "HERE" })).toHaveAttribute("href", "https://www.vistage.com/");
  await expect(page.locator("body")).not.toContainText(/Clarence|Pam Chair|Zed Chair/);

  // The way down to the chairs, and the way to ask.
  await expect(hero.getByRole("link", { name: "Meet the Chairs" })).toHaveAttribute("href", "/chairs");
  await expect(hero.getByRole("link", { name: "Book a CEO Interview" })).toHaveAttribute("href", "/interview");

  // A chair's own site is as it was: it names its chair, and has no Meet the chairs page.
  await page.goto(at("papa"));
  await expect(page.locator('[data-section="hero"]')).toContainText("Pam Chair");
  await expect(page.getByRole("link", { name: /Meet the chairs/i })).toHaveCount(0);
  expect((await page.goto(at("papa", "/chairs")))?.status()).toBe(404);
  await page.context().close();
});

test("Meet the chairs lists a chair once they have signed in, and the super admin can take them off the list", async ({ page, browser }) => {
  // Pam signs in for the first time, which makes her the chair of her site.
  await signIn(page, "pam@e2e.test");

  const guest = await visitor(browser, "198.51.100.62");
  await guest.goto(at("main"));
  await guest.locator('[data-section="hero"]').getByRole("link", { name: "Meet the Chairs" }).click();
  await expect(guest).toHaveURL(at("main", "/chairs"));
  await expect(guest).toHaveTitle("Meet the chairs | CEO Advisory Group");
  await expect(guest.getByRole("heading", { level: 1, name: "Meet the chairs" })).toBeVisible();

  const card = guest.getByRole("listitem").filter({ has: guest.getByRole("heading", { level: 2, name: "Pam Chair" }) });
  await expect(card).toContainText("Vistage Chair");
  await expect(card.getByRole("link", { name: "Visit the site of Pam Chair" })).toHaveAttribute("href", at("papa"));
  // Only what a chair shows on their own site: no phone number, no email address.
  await expect(guest.getByRole("list").filter({ has: card })).not.toContainText(/\(404\)|@/);
  // A site whose chair has not signed in is not listed, and neither is the main site itself.
  await expect(guest.getByRole("heading", { level: 2, name: "Clarence Williams" })).toHaveCount(0);
  await expectAccessible(guest);

  await card.getByRole("link", { name: "Visit the site of Pam Chair" }).click();
  await expect(guest).toHaveURL(at("papa"));
  await expect(guest.locator('[data-section="hero"]')).toContainText("Pam Chair");

  // The super admin's switch takes her off the list, and puts her back.
  await listing(browser, false);
  await guest.goto(at("main", "/chairs"));
  await expect(guest.getByRole("heading", { level: 2, name: "Pam Chair" })).toHaveCount(0);
  await listing(browser, true);
  await guest.goto(at("main", "/chairs"));
  await expect(guest.getByRole("heading", { level: 2, name: "Pam Chair" })).toBeVisible();
  await guest.context().close();
});

test("a link to a chair's page shared on the main domain is sent on to the first chair site", async ({ browser }) => {
  // The main domain used to show the first chair site, here "alpha", the oldest.
  const page = await visitor(browser, "198.51.100.63");
  const response = await page.goto(at("main", "/meetings/an-old-link?key=abc"));
  expect(page.url()).toBe(at("alpha", "/meetings/an-old-link?key=abc"));
  // That page was never made there, so the chair's own site says so.
  expect(response?.status()).toBe(404);
  // A page the main site has of its own is not sent anywhere.
  await page.goto(at("main", "/contact"));
  await expect(page).toHaveURL(at("main", "/contact"));
  await page.context().close();
});

test("a request on the main site waits for the super admin, who sends it to a chair", async ({ page, browser, request }) => {
  const before = (await fakeServices(request)).sent.length;

  // A visitor asks on the main site. Nobody's calendar comes next.
  const guest = await visitor(browser, "198.51.100.64");
  await guest.goto(at("main", "/interview"));
  await expect(guest.getByRole("heading", { level: 1, name: "Start with a 15-minute call" })).toBeVisible();
  await expect(guest.getByRole("listitem").filter({ hasText: "A Vistage Chair gets in touch for a 15-minute call" })).toBeVisible();
  await guest.getByLabel("Full name").fill("Mona Main");
  await guest.getByLabel("Email").fill("mona@example.com");
  await guest.getByLabel("Mobile phone").fill("(404) 555-0161");
  await guest.getByLabel("Company").fill("Main Street Co");
  await guest.getByLabel("Title").fill("Owner");
  await guest.getByLabel("Number of employees").selectOption("11 to 50");
  await guest.getByLabel("Annual revenue").selectOption("$1M to $4M");
  await guest.getByLabel(/What would you like to get from the call/).fill("Which group fits a company my size.");
  await guest.getByLabel("I agree to be contacted about this call.").check();
  await guest.getByRole("button", { name: "Send my request" }).click();
  await expect(guest.getByRole("heading", { name: "Request received" })).toBeVisible();
  await expect(guest.getByText("A Vistage Chair will be in touch to set up a 15-minute call.")).toBeVisible();
  await expect(guest).toHaveURL(at("main", "/interview"));
  await guest.context().close();

  // The super admin is told, and nobody else.
  const told = (await fakeServices(request)).sent.slice(before);
  expect(told.map((mail) => [mail.to, mail.subject])).toEqual([["owner@e2e.test", "New CEO interview request: Mona Main"]]);
  expect(told[0].text).toContain("They have no chair yet. Open them to choose the chair they go to:");

  // The super admin reaches the main site from the sidebar.
  await signIn(page, "owner@e2e.test");
  expect(await sidebarLinks(page)).toEqual(["All chair sites", "Chair outreach", "Main site"]);
  await page.getByRole("navigation", { name: "Dashboard" }).getByRole("link", { name: "Main site" }).click();
  await expect(page).toHaveURL(/\/dashboard\/main\/leads$/);
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { level: 1, name: "Guests & leads" })).toBeVisible();
  await expect(page.getByText("Everyone who asks for a CEO interview on the main site lands here.")).toBeVisible();
  // The main site has its front page and its board, and none of a chair's other screens.
  expect(await sidebarLinks(page)).toEqual(["Profile & integrations", "Front page", "Team & access", "Guests & leads", "Add-ons", "All chair sites", "Chair outreach", "Main site"]);

  // Mona waits in the first stage, with no chair.
  const firstStage = page.locator(".gl-col").first();
  await expect(firstStage.locator(".gl-card", { hasText: "Mona Main" })).toBeVisible();
  await page.getByRole("link", { name: "Open Mona Main" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("heading", { name: "Mona Main" })).toBeVisible();
  const choose = sheet.getByLabel("Send to a chair");
  await expect(choose.locator("option", { hasText: "Pam Chair · papa.localhost" })).toHaveCount(1);
  // The main site is not a chair, so it is not on the list.
  await expect(choose.locator("option", { hasText: "main.localhost" })).toHaveCount(0);
  await expect(sheet.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
  await choose.selectOption({ label: "Pam Chair · papa.localhost" });
  await answered(page, () => sheet.getByRole("button", { name: "Send", exact: true }).click());
  await expect(sheet.getByRole("status")).toHaveText("Sent to Pam Chair. They are on that chair's Guests & leads board now, and the chair's team has been told.");
  await expect(sheet.getByText(/^Sent to Pam Chair \(papa\.localhost\) on /)).toBeVisible();
  // Sent once: there is nothing left to choose or to move.
  await expect(sheet.getByLabel("Send to a chair")).toHaveCount(0);
  await expect(sheet.getByLabel("Move to stage")).toHaveCount(0);
  await sheet.getByRole("button", { name: "Close" }).click();

  // She has left the stages and stands in the record of who went where.
  await expect(page.locator(".gl-card", { hasText: "Mona Main" })).toHaveCount(0);
  const record = page.getByRole("region", { name: "Sent to a chair" }).getByRole("row").filter({ hasText: "Mona Main" });
  await expect(record).toContainText("Pam Chair");
  await expect(record).toContainText("papa.localhost");
  await expectAccessible(page);

  // The chair's team is told, as about anyone new.
  const after = (await fakeServices(request)).sent.slice(before + 1);
  expect(after.map((mail) => [mail.to, mail.subject])).toEqual([["pam@e2e.test", "New CEO interview request: Mona Main"]]);
  expect(after[0].text).toContain("Came from: Front page · main.localhost");
  expect(after[0].text).toMatch(/\/dashboard\/papa\/leads\?person=[0-9a-f-]{36}/);

  // Pam finds her on her own board, in her first stage, with her answers and where she came from.
  await signIn(page, "pam@e2e.test");
  await open(page, "/dashboard/papa/leads");
  const hers = page.locator(".gl-col").first().locator(".gl-card", { hasText: "Mona Main" });
  await expect(hers.locator(".gl-source")).toHaveText("Front page · main.localhost");
  await page.getByRole("link", { name: "Open Mona Main" }).click();
  const person = page.getByRole("dialog");
  await expect(person.getByRole("link", { name: "mona@example.com" })).toBeVisible();
  await expect(person.getByText("Which group fits a company my size.")).toBeVisible();
  await expect(person.getByText(/^Asked on the main site, main\.localhost, on .+\. Sent to you by /)).toBeVisible();
  // A chair has no way to send a person on: that is the super admin's alone.
  await expect(person.getByLabel("Send to a chair")).toHaveCount(0);
  await person.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("region", { name: "Sent to a chair" })).toHaveCount(0);

  // And no way into the main site's board.
  expect((await page.goto("/dashboard/main/leads"))?.status()).toBe(404);
  expect((await page.goto("/admin/main-site"))?.status()).toBe(404);
});
