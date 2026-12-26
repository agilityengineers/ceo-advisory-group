import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_ENV, E2E_PORT } from "../../playwright.config";
import { answered, e2eDb, expectAccessible, fakeServices, open, sidebarLinks, signIn } from "./helpers";

/**
 * The platform's own site, on the main domain, end to end.
 *
 * Its front page names no chair, and nothing on it leads to a chair or to
 * a list of chairs. A visitor who asks for a CEO interview says which
 * city and state they are in and lands on the main site's board. The
 * super admin is told and follows them up personally: the website sends
 * nobody to a chair. Passing a person on to a chair's board exists, but
 * is switched off until it is switched on for the main site.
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

/** Switches Send to a chair for the main site, as `setSiteFeature` stores it: there is no control for it in the dashboard. */
async function sendToChairSwitch(on: boolean) {
  await e2eDb().query(
    `insert into site_features (site_id, feature_key, enabled) select id, 'send_to_chair', $1 from sites where kind = 'main'
     on conflict (site_id, feature_key) do update set enabled = excluded.enabled`,
    [on],
  );
}

// Whatever happens here, the main site is left as it starts: with Send to a chair off.
test.afterAll(async () => sendToChairSwitch(false));

async function ask(page: Page, person: { name: string; email: string; company: string; city: string; state: string }) {
  await page.getByLabel("Full name").fill(person.name);
  await page.getByLabel("Email").fill(person.email);
  await page.getByLabel("Mobile phone").fill("(404) 555-0161");
  await page.getByLabel("Company").fill(person.company);
  await page.getByLabel("Title").fill("Owner");
  await page.getByLabel("City").fill(person.city);
  await page.getByLabel("State").selectOption({ label: person.state });
  await page.getByLabel("Number of employees").selectOption("11 to 50");
  await page.getByLabel("Annual revenue").selectOption("$1M to $4M");
  await page.getByLabel(/What would you like to get from the call/).fill("Which group fits a company my size.");
  await page.getByLabel("I agree to be contacted about this call.").check();
}

test("the main site names no chair and leads to no chair, while a chair's own site still names its chair", async ({ browser }) => {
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
  await expect(page.locator('a[href^="tel:"]')).toHaveCount(0);
  await expect(page.locator('a[href*="linkedin.com"]')).toHaveCount(0);
  await expect(page.locator('a[href*="/chair/"]')).toHaveCount(0);
  await expect(page.locator('a[href*="calendly.com"]')).toHaveCount(0);
  await expect(page.getByRole("link", { name: "HERE" })).toHaveAttribute("href", "https://www.vistage.com/");
  await expect(page.locator("body")).not.toContainText(/Clarence|Pam Chair|Zed Chair/);

  // And nothing leads to a list of chairs: there is no such link, and no such page.
  await expect(page.getByRole("link", { name: /chairs/i })).toHaveCount(0);
  await expect(page.locator('a[href*="chairs"]')).toHaveCount(0);
  // No link on the page leaves for another site of the platform.
  const elsewhere = await page.locator("a[href]").evaluateAll((links) => links.map((link) => (link as HTMLAnchorElement).href).filter((href) => /\.localhost/.test(new URL(href).hostname) && !href.startsWith(location.origin)));
  expect(elsewhere).toEqual([]);
  expect((await page.goto(at("main", "/chairs")))?.status()).toBe(404);

  // The one thing a visitor can do is ask.
  await page.goto(at("main"));
  await expect(hero.getByRole("link", { name: "Book a CEO Interview" })).toHaveAttribute("href", "/interview");

  // A chair's own site is as it was: it names its chair.
  await page.goto(at("papa"));
  await expect(page.locator('[data-section="hero"]')).toContainText("Pam Chair");
  expect((await page.goto(at("papa", "/chairs")))?.status()).toBe(404);
  await page.context().close();
});

test("a link to a chair's page shared on the main domain is sent on to the first chair site", async ({ browser, request }) => {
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

  // A file a speaker page or an advisor's profile handed out is sent on too, with the key that opens it.
  for (const path of ["/speakers/an-old-speaker/resources/abc123?key=members-key", "/trusted-advisors/an-old-advisor/resources/abc123?key=members-key"]) {
    const answer = await request.get(path, { headers: { "x-site-host": "main.localhost", "x-edge-secret": E2E_ENV.EDGE_SHARED_SECRET }, maxRedirects: 0 });
    expect(answer.status(), path).toBe(307);
    expect(answer.headers().location, path).toBe(`http://alpha.localhost${path}`);
  }
});

test("a request on the main site says which city and state the person is in, and waits for the super admin: nothing is sent to a chair", async ({ page, browser, request }) => {
  // Pam is a chair on the platform, signed in and ready. Nothing below may reach her.
  await signIn(page, "pam@e2e.test");
  const before = (await fakeServices(request)).sent.length;

  const guest = await visitor(browser, "198.51.100.64");
  await guest.goto(at("main", "/interview"));
  await expect(guest.getByRole("heading", { level: 1, name: "Start with a 15-minute call" })).toBeVisible();
  await expect(guest.getByRole("listitem").filter({ hasText: "We introduce you to a Vistage Chair in your area" })).toBeVisible();
  // The main site's form asks where the person is: a city, and a state from the list of fifty and the District of Columbia.
  await expect(guest.locator("form label.iv-label")).toHaveText([
    "Full name",
    "Email",
    "Mobile phone",
    "Company",
    "Title",
    "City",
    "State",
    "Number of employees",
    "Annual revenue",
    "What would you like to get from the call? (optional)",
  ]);
  const states = guest.getByLabel("State").locator("option");
  await expect(states).toHaveCount(52);
  await expect(states.first()).toHaveText("Select a state");
  await expect(states.nth(1)).toHaveText("Alabama");
  await expect(states.last()).toHaveText("Wyoming");
  await expectAccessible(guest);

  // Both are needed: without them the request is not sent, and nothing typed is lost.
  await ask(guest, { name: "Mona Main", email: "mona@example.com", company: "Main Street Co", city: "Savannah", state: "Georgia" });
  await guest.getByLabel("City").fill("");
  await guest.getByLabel("State").selectOption("");
  await guest.locator("form").evaluate((form) => ((form as HTMLFormElement).noValidate = true));
  await guest.getByRole("button", { name: "Send my request" }).click();
  await expect(guest.locator(".iv-alert")).toHaveText("Your request was not sent yet. Check the fields marked below.");
  await expect(guest.getByText("Enter your city.")).toBeVisible();
  await expect(guest.getByText("Choose your state.")).toBeVisible();
  await expect(guest.getByLabel("Full name")).toHaveValue("Mona Main");
  await expect(guest.getByLabel("Number of employees")).toHaveValue("11 to 50");
  await expect(guest.getByLabel("Annual revenue")).toHaveValue("$1M to $4M");

  await guest.getByLabel("City").fill("Savannah");
  await guest.getByLabel("State").selectOption({ label: "Georgia" });
  await guest.getByLabel("I agree to be contacted about this call.").check();
  await guest.getByRole("button", { name: "Send my request" }).click();
  await expect(guest.getByRole("heading", { name: "Request received" })).toBeVisible();
  await expect(guest.getByText("CEO Advisory Group will be in touch to introduce you to a Vistage Chair in your area.")).toBeVisible();
  // Nobody's calendar comes next: the visitor stays where they are.
  await expect(guest).toHaveURL(at("main", "/interview"));

  // A chair's own form asks for neither.
  await guest.goto(at("papa", "/interview"));
  await expect(guest.getByLabel("Full name")).toBeVisible();
  await expect(guest.getByLabel("City")).toHaveCount(0);
  await expect(guest.getByLabel("State")).toHaveCount(0);
  await guest.context().close();

  // The super admin is told where the person is. Nobody else is told anything.
  const told = (await fakeServices(request)).sent.slice(before);
  expect(told.map((mail) => [mail.to, mail.subject])).toEqual([
    ["owner@e2e.test", "New CEO interview request: Mona Main"],
    // Mona is told her request arrived. The general site names no chair, in its email as on its pages.
    ["mona@example.com", "We have your request for a CEO interview"],
  ]);
  expect(told[1].text).toMatch(/Someone from .+ will be in touch to set up a 15-minute call\./);
  expect(told[0].text).toContain("City and state: Savannah, GA");
  expect(told[0].text).toContain("Nobody is their chair: get in touch, and introduce them to a chair in their area.");

  // The super admin reaches the main site from the sidebar.
  await signIn(page, "owner@e2e.test");
  expect(await sidebarLinks(page)).toEqual(["All chair sites", "Chair outreach", "Dashboards", "Main site", "Areas", "Plans & billing", "People", "Email"]);
  await page.getByRole("navigation", { name: "Dashboard" }).getByRole("link", { name: "Main site" }).click();
  await expect(page).toHaveURL(/\/dashboard\/main\/leads$/);
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { level: 1, name: "Guests & leads" })).toBeVisible();
  await expect(page.getByText(/Nothing here is sent to a chair: use the stages and notes to keep track of what you did\./)).toBeVisible();
  // The main site has its front page and its board, and none of a chair's other screens.
  expect(await sidebarLinks(page)).toEqual(["Profile & integrations", "Front page", "Team & access", "Guests & leads", "Add-ons", "All chair sites", "Chair outreach", "Dashboards", "Main site", "Areas", "Plans & billing", "People", "Email"]);

  // Its stages are the steps the super admin takes, not a chair's.
  await expect(page.locator(".gl-col-head h2")).toHaveText(["New request", "Contacted", "Introduced to a chair", "Submitted to Vistage", "Not a fit"]);
  const mona = page.locator(".gl-col").first().locator(".gl-card", { hasText: "Mona Main" });
  await expect(mona).toContainText("Savannah, GA");
  // People can be found by where they are.
  await page.getByLabel("Find a person").fill("savannah");
  await expect(page.locator(".gl-card")).toHaveCount(1);
  await page.getByLabel("Find a person").fill("OR");
  await expect(page.locator(".gl-card", { hasText: "Vera Vistage" })).toBeVisible();
  await expect(page.locator(".gl-card", { hasText: "Mona Main" })).toHaveCount(0);
  await page.getByLabel("Find a person").fill("");

  // Nothing on the board sends anybody to a chair: no control on the person, no record of it on the page.
  await page.getByRole("link", { name: "Open Mona Main" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("heading", { name: "Mona Main" })).toBeVisible();
  await expect(sheet.locator(".gl-facts").first()).toContainText("CitySavannah");
  await expect(sheet.locator(".gl-facts").first()).toContainText("StateGeorgia");
  await expect(sheet.getByLabel("Send to a chair")).toHaveCount(0);
  await expect(sheet.getByRole("button", { name: "Send", exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Sent to a chair" })).toHaveCount(0);
  await expectAccessible(page);

  // What the super admin did with them is theirs to record: here, taken to Vistage's own site.
  await sheet.getByLabel("Move to stage").selectOption({ label: "Submitted to Vistage" });
  await answered(page, () => sheet.getByRole("button", { name: "Move", exact: true }).click());
  await expect(sheet.getByRole("status")).toHaveText("Moved to Submitted to Vistage.");
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(page.locator(".gl-col").nth(3).locator(".gl-card", { hasText: "Mona Main" })).toBeVisible();

  // Pam heard nothing and sees nothing: no email, nobody on her board, and no way into the main site's.
  expect((await fakeServices(request)).sent.slice(before).map((mail) => mail.to)).toEqual(["owner@e2e.test", "mona@example.com"]);
  await signIn(page, "pam@e2e.test");
  await open(page, "/dashboard/papa/leads");
  await expect(page.locator(".gl-card")).toHaveCount(0);
  expect((await page.goto("/dashboard/main/leads"))?.status()).toBe(404);
  expect((await page.goto("/admin/main-site"))?.status()).toBe(404);
});

test("once Send to a chair is switched on for the main site, the super admin can pass a person on to a chair's board by hand", async ({ page, browser, request }) => {
  await sendToChairSwitch(true);
  const before = (await fakeServices(request)).sent.length;

  const guest = await visitor(browser, "198.51.100.65");
  await guest.goto(at("main", "/interview"));
  await ask(guest, { name: "Nia Next", email: "nia@example.com", company: "Next Co", city: "Macon", state: "Georgia" });
  await guest.getByRole("button", { name: "Send my request" }).click();
  await expect(guest.getByRole("heading", { name: "Request received" })).toBeVisible();
  await guest.context().close();
  // Arriving still tells only the super admin, and Nia herself: nothing moves until they choose.
  expect((await fakeServices(request)).sent.slice(before).map((mail) => mail.to)).toEqual(["owner@e2e.test", "nia@example.com"]);

  await signIn(page, "owner@e2e.test");
  await open(page, "/dashboard/main/leads");
  await expect(page.getByText(/To pass one on to a chair on this platform, open them and choose the chair under Send to a chair\./)).toBeVisible();
  await expect(page.getByRole("region", { name: "Sent to a chair" })).toContainText("Nobody has been sent to a chair yet.");

  await page.getByRole("link", { name: "Open Nia Next" }).click();
  const sheet = page.getByRole("dialog");
  const choose = sheet.getByLabel("Send to a chair");
  await expect(choose.locator("option", { hasText: "Pam Chair · papa.localhost" })).toHaveCount(1);
  // The main site is not a chair, so it is not on the list.
  await expect(choose.locator("option", { hasText: "main.localhost" })).toHaveCount(0);
  await expect(sheet.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
  await expectAccessible(page);
  await choose.selectOption({ label: "Pam Chair · papa.localhost" });
  await answered(page, () => sheet.getByRole("button", { name: "Send", exact: true }).click());
  await expect(sheet.getByRole("status")).toHaveText("Sent to Pam Chair. They are on that chair's Guests & leads board now, and the chair's team has been told.");
  await expect(sheet.getByText(/^Sent to Pam Chair \(papa\.localhost\) on /)).toBeVisible();
  // Sent once: there is nothing left to choose or to move.
  await expect(sheet.getByLabel("Send to a chair")).toHaveCount(0);
  await expect(sheet.getByLabel("Move to stage")).toHaveCount(0);
  await sheet.getByRole("button", { name: "Close" }).click();

  // She has left the stages and stands in the record of who went where.
  await expect(page.locator(".gl-card", { hasText: "Nia Next" })).toHaveCount(0);
  const record = page.getByRole("region", { name: "Sent to a chair" }).getByRole("row").filter({ hasText: "Nia Next" });
  await expect(record).toContainText("Pam Chair");
  await expect(record).toContainText("papa.localhost");
  await expectAccessible(page);

  // The chair's team is told, as about anyone new.
  const after = (await fakeServices(request)).sent.slice(before + 2);
  expect(after.map((mail) => [mail.to, mail.subject])).toEqual([["pam@e2e.test", "New CEO interview request: Nia Next"]]);
  expect(after[0].text).toContain("Came from: Front page · main.localhost");
  expect(after[0].text).toContain("City and state: Macon, GA");
  expect(after[0].text).toMatch(/\/dashboard\/papa\/leads\?person=[0-9a-f-]{36}/);

  // Pam finds her on her own board, in her first stage, with her answers, where she is and where she came from.
  await signIn(page, "pam@e2e.test");
  await open(page, "/dashboard/papa/leads");
  const hers = page.locator(".gl-col").first().locator(".gl-card", { hasText: "Nia Next" });
  await expect(hers.locator(".gl-source")).toHaveText("Front page · main.localhost");
  await expect(hers).toContainText("Macon, GA");
  await page.getByRole("link", { name: "Open Nia Next" }).click();
  const person = page.getByRole("dialog");
  await expect(person.getByRole("link", { name: "nia@example.com" })).toBeVisible();
  await expect(person.getByText(/^Asked on the main site, main\.localhost, on .+\. Sent to you by /)).toBeVisible();
  // A chair has no way to send a person on: that is the super admin's alone.
  await expect(person.getByLabel("Send to a chair")).toHaveCount(0);
  await person.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("region", { name: "Sent to a chair" })).toHaveCount(0);

  // Switched off again, the control is gone, and the record of who went where stays.
  await sendToChairSwitch(false);
  await signIn(page, "owner@e2e.test");
  await open(page, "/dashboard/main/leads");
  await page.getByRole("link", { name: "Open Wanda Waiting" }).click();
  await expect(page.getByRole("dialog").getByLabel("Send to a chair")).toHaveCount(0);
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("region", { name: "Sent to a chair" }).getByRole("row").filter({ hasText: "Nia Next" })).toBeVisible();
});
