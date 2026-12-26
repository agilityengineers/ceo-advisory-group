import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { E2E_ENV, E2E_PORT } from "../../playwright.config";
import { acceptDialogs, answered, expectAccessible, expectNotFound, expectToMatchDesign, fakeServices, open, sidebarLinks, signIn, type DesignPart } from "./helpers";

/**
 * Trusted Advisors, end to end: the chair's screen, the public page and
 * each profile, the advisor's sign-in and their own dashboard.
 *
 * "lima" (chair lee) starts unverified: the first tests take it through
 * asking, verification and publishing, and invite its first advisor.
 * "mike" (chair mia) starts verified and published, with advisors ann
 * (contact shown), ben (contact private) and cal (members only). Runs in
 * order; each test builds on the one before.
 */
test.describe.configure({ mode: "serial" });

const at = (slug: string, pathname = "/") => `http://${slug}.localhost:${E2E_PORT}${pathname}`;
const MIKE = "/dashboard/mike/trusted-advisors";
const LIMA = "/dashboard/lima/trusted-advisors";
const KEY = "mike-members-key-000000000000000001";

/** A request to a site's own address, as the Cloudflare Worker passes it on. */
const siteGet = (request: APIRequestContext, slug: string, pathname: string) =>
  request.get(pathname, { headers: { "x-site-host": `${slug}.localhost`, "x-edge-secret": E2E_ENV.EDGE_SHARED_SECRET }, maxRedirects: 0 });

/** A visitor: a fresh browser with nobody signed in. */
async function visitor(browser: Browser, options: { address?: string; scripts?: boolean; width?: number } = {}) {
  const context = await browser.newContext({
    viewport: { width: options.width ?? 1440, height: 900 },
    javaScriptEnabled: options.scripts ?? true,
    extraHTTPHeaders: options.address ? { "x-forwarded-for": options.address } : undefined,
  });
  return context.newPage();
}

/** Someone else signed in, in their own browser. */
async function person(browser: Browser, email: string) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  acceptDialogs(page);
  await signIn(page, email);
  return page;
}

async function setSwitch(page: Page, name: string, on: boolean) {
  const control = page.getByRole("switch", { name, exact: true });
  if ((await control.getAttribute("aria-checked")) !== String(on)) await answered(page, () => control.click());
  await expect(control).toHaveAttribute("aria-checked", String(on));
  await expect(control).not.toHaveAttribute("data-busy", "true");
}

/** Clicks, and waits for the server to answer the action it sends. */
async function act(page: Page, click: () => Promise<void>) {
  await answered(page, click);
}

async function publish(page: Page) {
  await act(page, () => page.getByRole("button", { name: "Publish", exact: true }).click());
  await expect(page.getByRole("status").filter({ hasText: "Published. Visitors see the page as it is now." })).toBeVisible();
}

async function switchFeature(browser: Browser, site: string, on: boolean) {
  const owner = await person(browser, "owner@e2e.test");
  await open(owner, "/admin/sites");
  const feature = owner.getByRole("switch", { name: `Trusted Advisors page for ${site}.localhost` }).last();
  if ((await feature.getAttribute("aria-checked")) !== String(on)) await answered(owner, () => feature.click());
  await expect(feature).toHaveAttribute("aria-checked", String(on));
  await expect(feature).not.toHaveAttribute("data-busy", "true");
  await owner.context().close();
}

test("a chair asks to be verified, the super admin verifies and switches the page on, and the chair publishes", async ({ page, browser, request }) => {
  acceptDialogs(page);
  await signIn(page, "lee@e2e.test");
  await open(page, LIMA);
  await expect(page.getByRole("heading", { name: "This page is for chairs with a Trusted Advisor group" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Publish" })).toHaveCount(0);
  // The rest of the screen is shown but closed.
  await expect(page.locator(".as-closed")).toHaveAttribute("inert", "");
  await expectAccessible(page);
  expect((await siteGet(request, "lima", "/trusted-advisors")).status()).toBe(404);

  const before = (await fakeServices(request)).sent.length;
  await page.getByLabel("Vistage name or number of your Trusted Advisor group").fill("TA 07730");
  await act(page, () => page.getByRole("button", { name: "Ask to be verified" }).click());
  await expect(page.getByRole("status").filter({ hasText: "Sent. The platform admin will confirm your group with Vistage" })).toBeVisible();
  const sent = (await fakeServices(request)).sent.slice(before);
  expect(sent.map((mail) => [mail.to, mail.from, mail.subject])).toEqual([["owner@e2e.test", "noreply@localhost", "Trusted Advisor group to verify: Lima CEO Group"]]);

  const owner = await person(browser, "owner@e2e.test");
  await open(owner, "/admin/sites");
  const lima = owner.getByRole("region", { name: "Trusted Advisor groups" }).getByRole("row", { name: /lima\.localhost/ });
  // The super admin checks the group with Vistage by its number.
  await expect(lima).toContainText("TA 07730");
  await lima.getByRole("button", { name: "Mark verified" }).click();
  await expect(lima).toContainText("Confirmed with Vistage on");
  await owner.context().close();
  // Verified, but switched off: the screen and its link are gone.
  await open(page, "/dashboard/lima/leads");
  expect(await sidebarLinks(page)).not.toContain("Trusted Advisors");
  await expectNotFound(page, LIMA);

  await switchFeature(browser, "lima", true);
  await open(page, LIMA);
  await expect(page.getByRole("status").filter({ hasText: "Your Trusted Advisor group is verified. Confirmed with Vistage by the platform admin on" })).toBeVisible();
  // The name visitors read is the chair's to give; the Vistage number stays on this screen.
  await expect(page.getByLabel("Group name visitors see")).toHaveValue("");
  await expect(page.getByText("Your group's Vistage name or number, TA 07730, stays private.")).toBeVisible();
  await page.getByLabel("Group name visitors see").fill("Lima Trusted Advisors");
  await act(page, () => page.getByLabel("Group name visitors see").blur());
  await expect(page.getByText("The page is not published yet.")).toBeVisible();
  await page.getByLabel("Headline").fill("Advisors our members trust.");
  await act(page, () => page.getByLabel("Headline").blur());
  expect((await siteGet(request, "lima", "/trusted-advisors")).status()).toBe(404);
  await publish(page);
  const guest = await visitor(browser);
  await guest.goto(at("lima", "/trusted-advisors"));
  await expect(guest.getByRole("heading", { level: 1, name: "Trusted Advisors" })).toBeVisible();
  await expect(guest.getByText("Advisors our members trust.")).toBeVisible();
  await expect(guest.getByText("Lima Trusted Advisors · Vistage Trusted Advisor group")).toBeVisible();
  expect(await guest.content()).not.toContain("07730");
  await guest.context().close();
});

test("the chair invites an advisor, who signs in through the advisor sign-in and lands on their own dashboard", async ({ page, browser, request }) => {
  await signIn(page, "lee@e2e.test");
  await open(page, LIMA);
  const before = (await fakeServices(request)).sent.length;
  await page.getByLabel("Name", { exact: true }).fill("Liam Law");
  await page.getByLabel("Email address").fill("liam@e2e.test");
  await page.getByLabel("Profession", { exact: true }).selectOption({ label: "Add a profession" });
  await page.getByLabel("New profession").fill("Wealth planning");
  await act(page, () => page.getByRole("button", { name: "Send invitation" }).click());
  await expect(page.getByRole("status").filter({ hasText: "An invitation is on its way to liam@e2e.test." })).toBeVisible();
  const row = page.getByRole("row", { name: /Liam Law/ });
  await expect(row).toContainText("Wealth planning");
  await expect(row).toContainText("Invited");
  const sent = (await fakeServices(request)).sent.slice(before);
  expect(sent.map((mail) => [mail.to, mail.fromName, mail.subject])).toEqual([["liam@e2e.test", "Lee Chair", "You are invited to Lima Trusted Advisors"]]);
  // The new profession joins the filters.
  await expect(page.getByLabel("Professions shown as filters")).toHaveValue(/Wealth planning$/);

  // The page's sign-in link goes to the advisor sign-in on the app's own address.
  const guest = await visitor(browser);
  await guest.goto(at("lima", "/trusted-advisors"));
  const signInLink = guest.getByRole("link", { name: "Trusted Advisor sign-in" });
  await expect(signInLink).toHaveAttribute("href", `http://localhost:${E2E_PORT}/advisor/sign-in?site=lima`);
  await signInLink.click();
  await expect(guest.getByRole("heading", { name: "Your Trusted Advisor profile" })).toBeVisible();
  await expect(guest.getByText("For members of Lima Trusted Advisors, the Vistage Trusted Advisor group chaired by Lee Chair.")).toBeVisible();
  await expect(guest.getByText("Use the email address your chair invited.")).toBeVisible();
  await expect(guest.getByText("Only Trusted Advisors invited by the chair can sign in.")).toBeVisible();
  await expect(guest.getByLabel("Keep me signed in")).toHaveCount(0);
  await guest.getByLabel("Email").fill("liam@e2e.test");
  await guest.getByRole("button", { name: "Sign in" }).click();
  await guest.waitForURL(`http://localhost:${E2E_PORT}/advisor/lima`);
  await expect(guest.getByRole("heading", { level: 1, name: "My profile" })).toBeVisible();
  await expect(guest.getByLabel("Your name")).toHaveValue("Liam Law");
  await expect(guest.getByLabel("Profession", { exact: true })).toHaveValue("Wealth planning");
  await expect(guest.getByRole("navigation", { name: "Your profile" }).getByRole("link")).toHaveText(["My profile", "View my page", "All Trusted Advisors"]);
  await guest.context().close();

  await open(page, LIMA);
  await expect(page.getByRole("row", { name: /Liam Law/ })).toContainText("Signed in");
});

test("an advisor reaches only their own screen: no dashboard address, no other site", async ({ browser }) => {
  const liam = await person(browser, "liam@e2e.test");
  await expect(liam).toHaveURL(/\/advisor\/lima$/);
  for (const path of ["/dashboard/lima", "/dashboard/lima/trusted-advisors", "/dashboard/lima/leads", "/dashboard/lima/profile", "/dashboard/lima/team", "/preview/lima", "/preview/lima/trusted-advisors", "/admin/sites", "/advisor/mike", "/advisor/alpha"]) {
    await expectNotFound(liam, path);
  }
  await liam.goto("/dashboard");
  await expect(liam).toHaveURL(/\/advisor\/lima$/);
  // Sign out returns to the advisor sign-in.
  await liam.getByRole("button", { name: "Sign out" }).click();
  await expect(liam).toHaveURL(/\/advisor\/sign-in$/);
  await liam.context().close();
});

test("the public page lists the advisors with their filters, with and without scripts", async ({ browser }) => {
  for (const scripts of [true, false]) {
    const guest = await visitor(browser, { scripts });
    await guest.goto(at("mike", "/trusted-advisors"));
    const cards = guest.locator(".ta-card");
    await expect(cards.locator("h3")).toHaveText(["Ann Adams", "Ben Brooks"]);
    await expect(cards.filter({ hasText: "Ben Brooks" })).toContainText("Contact details shared by introduction");
    await expect(cards.filter({ hasText: "Ben Brooks" }).getByRole("link", { name: /^Contact/ })).toHaveCount(0);
    await expect(cards.filter({ hasText: "Ann Adams" }).getByRole("link", { name: "Contact Ann Adams" })).toHaveAttribute("href", "/trusted-advisors/ann-adams#contact");
    await expect(guest.getByText("3 advisors across 3 professions")).toBeVisible();
    await expect(guest.getByText("They live and work in Atlanta, Georgia.")).toBeVisible();
    // The chair's name leads to their chair page.
    await expect(guest.locator(".ta-group-by").getByRole("link", { name: "Mia Chair" })).toHaveAttribute("href", "/chair/mia-chair");

    const filters = guest.getByRole("navigation", { name: "Filter by profession" });
    await expect(filters.getByRole("link", { name: "All professions" })).toHaveAttribute("aria-current", "true");
    await filters.getByRole("link", { name: "Business law" }).click();
    await expect(guest).toHaveURL(/profession=Business\+law/);
    await expect(cards.locator("h3")).toHaveText(["Ben Brooks"]);
    await expect(filters.getByRole("link", { name: "Business law" })).toHaveAttribute("aria-current", "true");
    await filters.getByRole("link", { name: "Marketing" }).click();
    await expect(guest.getByText("No advisors in Marketing yet.")).toBeVisible();
    await guest.context().close();
  }
});

test("private contact details never reach the page, and a profile shows them only while they are shown", async ({ browser, request }) => {
  const ann = await (await siteGet(request, "mike", "/trusted-advisors/ann-adams")).text();
  expect(ann).toContain("ann@adamscpa.example");
  const benResponse = await siteGet(request, "mike", "/trusted-advisors/ben-brooks");
  expect(benResponse.status()).toBe(200);
  const ben = await benResponse.text();
  const list = await (await siteGet(request, "mike", "/trusted-advisors")).text();
  for (const secret of ["ben.secret@brookslaw.example", "555-0142", "cal.example/ben-secret", "brookslaw.example", "ben-secret-example"]) {
    expect(ben).not.toContain(secret);
    expect(list).not.toContain(secret);
  }
  expect(ben).toContain("a•••••••@••••••••.com");

  const guest = await visitor(browser);
  await guest.goto(at("mike", "/trusted-advisors/ben-brooks"));
  await expect(guest.getByRole("heading", { name: "Ben's contact details" })).toBeVisible();
  await expect(guest.getByText("This advisor's contact details are private. Ask for an introduction.")).toBeVisible();
  await expect(guest.getByRole("link", { name: /Contact Ben/ })).toHaveCount(0);
  await guest.goto(at("mike", "/trusted-advisors/ann-adams"));
  await expect(guest.getByRole("link", { name: "Email ann@adamscpa.example" })).toHaveAttribute("href", "mailto:ann@adamscpa.example");
  await expect(guest.getByRole("link", { name: /Book a call with Ann/ })).toHaveAttribute("href", "https://cal.example/ann-adams");
  await guest.context().close();
});

test("contact details: private by the chair, private by the advisor, and the advisor's choice only while the chair allows it", async ({ page, browser, request }) => {
  await signIn(page, "mia@e2e.test");
  await open(page, MIKE);
  await setSwitch(page, "Show contact details for Ann Adams", false);
  await expect(page.getByRole("row", { name: /Ann Adams/ })).toContainText("Private");
  let html = await (await siteGet(request, "mike", "/trusted-advisors/ann-adams")).text();
  expect(html).not.toContain("ann@adamscpa.example");
  expect(html).not.toContain("555-0110");
  await setSwitch(page, "Show contact details for Ann Adams", true);
  html = await (await siteGet(request, "mike", "/trusted-advisors/ann-adams")).text();
  expect(html).toContain("ann@adamscpa.example");

  // Ann signs in for the first time and makes her own details private.
  const ann = await person(browser, "ann@e2e.test");
  await expect(ann).toHaveURL(/\/advisor\/mike$/);
  const sees = ann.getByRole("region", { name: "What a visitor sees" }).or(ann.locator("section[aria-labelledby='vs-h']"));
  await expect(sees).toContainText("ann@adamscpa.example");
  await setSwitch(ann, "Show my contact details on my page", false);
  await expect(ann.getByText("Off. Visitors see them blurred and ask for an introduction.")).toBeVisible();
  await expect(sees.getByLabel("Hidden").first()).toHaveText("a•••••••@••••••••.com");
  await expect(sees).not.toContainText("ann@adamscpa.example");
  html = await (await siteGet(request, "mike", "/trusted-advisors/ann-adams")).text();
  expect(html).not.toContain("ann@adamscpa.example");
  await expect(page.getByRole("row", { name: /Ann Adams/ })).toContainText(/Private|Shown/);

  // The chair takes the choice back: the advisor's switch locks.
  await open(page, MIKE);
  await expect(page.getByRole("row", { name: /Ann Adams/ })).toContainText("Private");
  await setSwitch(page, "Advisors choose whether their contact details show", false);
  await ann.reload();
  await expect(ann.getByRole("switch", { name: "Show my contact details on my page" })).toBeDisabled();
  await expect(ann.getByText("Your chair decides this for the whole group. Ask Mia Chair if you would like it changed.")).toBeVisible();
  await expectAccessible(ann);
  await setSwitch(page, "Advisors choose whether their contact details show", true);
  await setSwitch(page, "Show contact details for Ann Adams", true);
  await ann.context().close();
});

test("an advisor's edits wait for the chair while review is on, and go live at once while it is off", async ({ page, browser, request }) => {
  const ann = await person(browser, "ann@e2e.test");
  await expect(ann.getByText("Your changes go to Mia Chair for approval before they show on your page.")).toBeVisible();
  await ann.getByLabel("One line on who you help").fill("Helps family firms keep more of what they earn.");
  await ann.getByLabel("Service 3").fill("Estate planning");
  const before = (await fakeServices(request)).sent.length;
  await act(ann, () => ann.getByRole("button", { name: "Send for approval" }).click());
  await expect(ann.getByRole("status").filter({ hasText: "Sent. Your chair will review your changes before they show on your page." })).toBeVisible();
  expect((await fakeServices(request)).sent.slice(before).map((mail) => [mail.to, mail.subject])).toEqual([["mia@e2e.test", "Ann Adams sent changes to their profile"]]);
  let html = await (await siteGet(request, "mike", "/trusted-advisors/ann-adams")).text();
  expect(html).not.toContain("Helps family firms");

  await signIn(page, "mia@e2e.test");
  await open(page, MIKE);
  await expect(page.getByRole("row", { name: /Ann Adams/ })).toContainText("Changes to review");
  await page.getByRole("link", { name: "Edit Ann Adams" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Ann Adams" })).toBeVisible();
  const review = page.locator("section[aria-labelledby='rv-h']");
  await expect(review.getByRole("listitem")).toHaveText(["One line on who they help", "Services"]);
  await expectAccessible(page);
  await act(page, () => review.getByRole("button", { name: "Approve changes" }).click());
  await expect(page.getByRole("status").filter({ hasText: "Approved. Their page shows the changes now." })).toBeVisible();
  html = await (await siteGet(request, "mike", "/trusted-advisors/ann-adams")).text();
  expect(html).toContain("Helps family firms keep more of what they earn.");
  expect(html).toContain("Estate planning");

  // Review off: the button and its note change, and a save is live at once.
  await open(page, MIKE);
  await setSwitch(page, "Review changes before they go live", false);
  await ann.reload();
  await expect(ann.getByText("Your changes show on your page as soon as you save.")).toBeVisible();
  await ann.getByLabel("Title", { exact: true }).fill("Managing partner");
  await act(ann, () => ann.getByRole("button", { name: "Save and publish" }).click());
  await expect(ann.getByRole("status").filter({ hasText: "Saved. Your page shows it now." })).toBeVisible();
  html = await (await siteGet(request, "mike", "/trusted-advisors/ann-adams")).text();
  expect(html).toContain("Managing partner, Adams CPA");
  await setSwitch(page, "Review changes before they go live", true);
  await ann.context().close();
});

test("the chair edits an advisor's page in full, live at once", async ({ page, request }) => {
  acceptDialogs(page);
  await signIn(page, "mia@e2e.test");
  await open(page, MIKE);
  await page.getByRole("link", { name: "Edit Ben Brooks" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Ben Brooks" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.getByLabel("About you and your firm").fill("Ben works with founders on their first big deals.");
  await page.getByRole("button", { name: "Add a link" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a link" });
  await dialog.getByLabel("Title").fill("Deal checklist");
  await dialog.getByLabel("Link").fill("https://brookslaw.example/deals");
  await dialog.getByRole("button", { name: "Add the link" }).click();
  await expect(page.getByRole("row", { name: /Deal checklist/ })).toContainText("Article");
  await act(page, () => page.getByRole("button", { name: "Save", exact: true }).click());
  await expect(page.getByRole("status").filter({ hasText: "Saved. Their page shows it now." })).toBeVisible();
  const html = await (await siteGet(request, "mike", "/trusted-advisors/ben-brooks")).text();
  expect(html).toContain("Ben works with founders on their first big deals.");
  expect(html).toContain("Deal checklist");
  // The link is reached only through the profile's own resource address.
  expect(html).not.toContain("brookslaw.example/deals");
  const resource = /href="(\/trusted-advisors\/ben-brooks\/resources\/[a-z0-9]+)"/.exec(html)?.[1];
  expect(resource).toBeTruthy();
  const opened = await siteGet(request, "mike", resource!);
  expect(opened.status()).toBe(302);
  expect(opened.headers().location).toBe("https://brookslaw.example/deals");
});

test("a members-only advisor, and a members-only page, need the private link", async ({ page, browser, request }) => {
  expect((await siteGet(request, "mike", "/trusted-advisors/cal-carter")).status()).toBe(404);
  expect((await siteGet(request, "mike", `/trusted-advisors/cal-carter?key=${KEY}`)).status()).toBe(200);
  const member = await visitor(browser);
  await member.goto(at("mike", `/trusted-advisors?key=${KEY}`));
  const cal = member.locator(".ta-card").filter({ hasText: "Cal Carter" });
  await expect(cal).toContainText("Members only");
  await cal.getByRole("link", { name: "View profile of Cal Carter" }).click();
  await expect(member).toHaveURL(at("mike", `/trusted-advisors/cal-carter?key=${KEY}`));
  await expect(member.getByRole("heading", { level: 1, name: "Cal Carter" })).toBeVisible();
  await member.getByRole("link", { name: "All Trusted Advisors" }).click();
  await expect(member).toHaveURL(at("mike", `/trusted-advisors?key=${KEY}`));

  await signIn(page, "mia@e2e.test");
  await open(page, MIKE);
  await setSwitch(page, "Members only", true);
  await expect(page.getByLabel("Private link for members")).toHaveValue(`http://mike.localhost:${E2E_PORT}/trusted-advisors?key=${KEY}`);
  await expect(page.getByText("Only people with the private link see the page.")).toBeVisible();
  await publish(page);
  const guest = await visitor(browser);
  await guest.goto(at("mike", "/trusted-advisors"));
  await expect(guest.getByRole("heading", { name: "For members" })).toBeVisible();
  await expect(guest.locator(".ta-card")).toHaveCount(0);
  await expect(guest.getByRole("combobox", { name: "Advisor", exact: true })).toHaveCount(0);
  await expectAccessible(guest);
  expect((await siteGet(request, "mike", "/trusted-advisors/ann-adams")).status()).toBe(404);
  await member.reload();
  await expect(member.locator(".ta-card")).toHaveCount(3);

  await setSwitch(page, "Members only", false);
  await publish(page);
  await guest.reload();
  await expect(guest.locator(".ta-card")).toHaveCount(2);
  await guest.context().close();
  await member.context().close();
});

test("an introduction lands on the board and the right people are emailed", async ({ page, browser, request }) => {
  let before = (await fakeServices(request)).sent.length;
  const guest = await visitor(browser, { address: "203.0.113.91" });
  await guest.goto(at("mike", "/trusted-advisors/ann-adams"));
  await expect(guest.getByText("Your request goes to the advisor and to Mia Chair.")).toBeVisible();
  await guest.getByLabel("Full name").fill("Gia Guest");
  await guest.getByLabel("Email", { exact: true }).fill("gia@guest.example");
  await guest.getByLabel("Company", { exact: true }).fill("Guest Co");
  await guest.getByLabel("Your Vistage group").selectOption("Small Business");
  await guest.getByLabel("What do you need help with?").fill("Planning to sell my company next year.");
  await guest.getByRole("button", { name: "Request an introduction" }).last().click();
  await expect(guest.getByRole("heading", { name: "Request received" })).toBeVisible();
  let sent = (await fakeServices(request)).sent.slice(before);
  // The advisor and the chair get the request; Gia is told it arrived, in the chair's name.
  expect(sent.map((mail) => [mail.to, mail.subject]).sort()).toEqual([
    ["ann@adamscpa.example", "Introduction request from Gia Guest"],
    ["gia@guest.example", "We have your introduction request"],
    ["mia@e2e.test", "New introduction request: Gia Guest"],
  ]);
  const thanks = sent.find((mail) => mail.to === "gia@guest.example")!;
  expect(thanks.fromName).toBe("Mia Chair");
  expect(thanks.text).toContain("Thank you for asking for an introduction to Ann Adams.");

  await signIn(page, "mia@e2e.test");
  await open(page, "/dashboard/mike/leads");
  const card = page.locator(".gl-card").filter({ hasText: "Gia Guest" });
  await expect(card.locator(".gl-kind")).toHaveText("Introduction");
  await expect(card.locator(".gl-source")).toHaveText("Trusted Advisors page · Ann Adams");

  // "Me only": the advisor is not emailed.
  await open(page, MIKE);
  await page.getByLabel("Requests go to").selectOption({ label: "Me only" });
  await publish(page);
  before = (await fakeServices(request)).sent.length;
  await guest.goto(at("mike", "/trusted-advisors"));
  await expect(guest.getByText("Your request goes to Mia Chair.")).toBeVisible();
  await guest.getByLabel("Full name").fill("Hal Helper");
  await guest.getByLabel("Email", { exact: true }).fill("hal@helper.example");
  await guest.getByRole("combobox", { name: "Advisor", exact: true }).selectOption({ label: "Ben Brooks · Business law" });
  await guest.getByLabel("What do you need help with?").fill("A contract review.");
  await guest.getByRole("button", { name: "Request an introduction" }).last().click();
  await expect(guest.getByRole("heading", { name: "Request received" })).toBeVisible();
  sent = (await fakeServices(request)).sent.slice(before);
  expect(sent.map((mail) => mail.to)).toEqual(["mia@e2e.test", "hal@helper.example"]);

  // "The advisor only": the chair is not emailed, and the person is still on the board.
  await page.getByLabel("Requests go to").selectOption({ label: "The advisor only" });
  await publish(page);
  before = (await fakeServices(request)).sent.length;
  await guest.goto(at("mike", "/trusted-advisors/ben-brooks"));
  await guest.getByLabel("Full name").fill("Ivy Ask");
  await guest.getByLabel("Email", { exact: true }).fill("ivy@ask.example");
  await guest.getByLabel("What do you need help with?").fill("A partnership agreement.");
  await guest.getByRole("button", { name: "Request an introduction" }).last().click();
  await expect(guest.getByRole("heading", { name: "Request received" })).toBeVisible();
  sent = (await fakeServices(request)).sent.slice(before);
  expect(sent.map((mail) => mail.to)).toEqual(["ben.secret@brookslaw.example", "ivy@ask.example"]);
  // The advisor's private address is in nobody's email but their own.
  expect(sent.find((mail) => mail.to === "ivy@ask.example")?.text).not.toContain("ben.secret");
  await open(page, "/dashboard/mike/leads");
  await expect(page.locator(".gl-card").filter({ hasText: "Ivy Ask" }).locator(".gl-source")).toHaveText("Trusted Advisors page · Ben Brooks");

  await open(page, MIKE);
  await page.getByLabel("Requests go to").selectOption({ label: "The advisor and me" });
  await publish(page);
  await guest.context().close();
});

test("the introduction form works without scripts", async ({ browser, request }) => {
  const before = (await fakeServices(request)).sent.length;
  const guest = await visitor(browser, { scripts: false, address: "203.0.113.92" });
  await guest.goto(at("mike", "/trusted-advisors"));
  await guest.getByLabel("Full name").fill("Nia Noscript");
  await guest.getByLabel("Email", { exact: true }).fill("nia@noscript.example");
  await guest.getByLabel("What do you need help with?").fill("Someone for our benefits plan.");
  await guest.getByRole("button", { name: "Request an introduction" }).last().click();
  await expect(guest.getByRole("heading", { name: "Request received" })).toBeVisible();
  expect((await fakeServices(request)).sent.slice(before).map((mail) => mail.to)).toEqual(["mia@e2e.test", "nia@noscript.example"]);
  await guest.context().close();
});

test("the chair page's Trusted Advisor group card links to the page", async ({ browser }) => {
  const guest = await visitor(browser);
  await guest.goto(at("mike", "/chair/mia-chair"));
  await expect(guest.getByRole("link", { name: "Meet the Trusted Advisors" })).toHaveAttribute("href", "/trusted-advisors");
  await guest.context().close();
});

test("another site reaches none of it, and with the page switched off nothing answers", async ({ page, browser, request }) => {
  await signIn(page, "alice@e2e.test");
  await expectNotFound(page, MIKE);
  await expectNotFound(page, "/preview/mike/trusted-advisors");
  expect((await siteGet(request, "alpha", "/trusted-advisors")).status()).toBe(404);
  expect((await siteGet(request, "alpha", "/trusted-advisors/ann-adams")).status()).toBe(404);
  // A visitor on mike's address cannot ask about lima's advisor.
  expect((await siteGet(request, "mike", "/trusted-advisors/liam-law")).status()).toBe(404);

  await switchFeature(browser, "mike", false);
  for (const path of ["/trusted-advisors", "/trusted-advisors/ann-adams", "/trusted-advisors/ann-adams/resources/annlink01"]) {
    expect((await siteGet(request, "mike", path)).status(), path).toBe(404);
  }
  const mia = await person(browser, "mia@e2e.test");
  await expectNotFound(mia, MIKE);
  await open(mia, "/dashboard/mike/leads");
  expect(await sidebarLinks(mia)).not.toContain("Trusted Advisors");
  const ann = await person(browser, "ann@e2e.test");
  await expect(ann.getByRole("heading", { name: "Your profile is not open right now" })).toBeVisible();
  await expectNotFound(ann, "/advisor/mike");
  const guest = await visitor(browser);
  await guest.goto(at("mike", "/chair/mia-chair"));
  await expect(guest.getByRole("link", { name: "Meet the Trusted Advisors" })).toHaveCount(0);
  await switchFeature(browser, "mike", true);
  await mia.context().close();
  await ann.context().close();
  await guest.context().close();
});

test("removing an advisor takes their page down and ends their access", async ({ page, browser, request }) => {
  acceptDialogs(page);
  await signIn(page, "lee@e2e.test");
  await open(page, LIMA);
  expect((await siteGet(request, "lima", "/trusted-advisors/liam-law")).status()).toBe(200);
  await act(page, () => page.getByRole("button", { name: "Remove Liam Law" }).click());
  await expect(page.getByRole("status").filter({ hasText: "Removed. Their page is down and they can no longer sign in." })).toBeVisible();
  await expect(page.getByRole("row", { name: /Liam Law/ })).toHaveCount(0);
  expect((await siteGet(request, "lima", "/trusted-advisors/liam-law")).status()).toBe(404);
  const liam = await person(browser, "liam@e2e.test");
  await expectNotFound(liam, "/advisor/lima");
  await liam.context().close();
});

test.describe("WCAG AA", () => {
  test("the chair's screen, an advisor open for editing, and the preview", async ({ page }) => {
    await signIn(page, "mia@e2e.test");
    await open(page, MIKE);
    await expectAccessible(page);
    await page.getByRole("link", { name: "Edit Ann Adams" }).click();
    await page.waitForLoadState("networkidle");
    await expectAccessible(page);
    await open(page, "/preview/mike/trusted-advisors");
    await expectAccessible(page);
  });

  test("the public page, a profile with details shown and private, and the form's answer", async ({ browser }) => {
    const guest = await visitor(browser, { address: "203.0.113.93" });
    await guest.goto(at("mike", "/trusted-advisors"));
    await expectAccessible(guest);
    await guest.goto(at("mike", "/trusted-advisors?profession=Business+law"));
    await expectAccessible(guest);
    await guest.goto(at("mike", "/trusted-advisors/ann-adams"));
    await expectAccessible(guest);
    await guest.goto(at("mike", "/trusted-advisors/ben-brooks"));
    await expectAccessible(guest);
    await guest.getByRole("button", { name: "Request an introduction" }).last().click();
    await expect(guest.getByText("Your request was not sent yet. Check the fields marked below.")).toBeVisible();
    await expectAccessible(guest);
    await guest.context().close();
  });

  test("the advisor sign-in and the advisor's own dashboard", async ({ page, browser }) => {
    await page.goto("/advisor/sign-in?site=mike");
    await expectAccessible(page);
    const ann = await person(browser, "ann@e2e.test");
    await expectAccessible(ann);
    await open(ann, "/advisor/mike/preview");
    await expect(ann.getByRole("heading", { level: 1, name: "Ann Adams" })).toBeVisible();
    await expectAccessible(ann);
    await ann.context().close();
  });
});

test.describe("matches the design", () => {
  const sw: DesignPart[] = [
    { name: "switch target", design: ".sw", built: ".sw", props: ["width", "height"] },
    { name: "switch track", design: ".sw > span", built: ".sw-track", props: ["width", "height", "borderTopLeftRadius"] },
  ];

  test("AdvisorsSetup.dc.html", async ({ page, browser }) => {
    await signIn(page, "mia@e2e.test");
    await open(page, MIKE);
    const parts: DesignPart[] = [
      { name: "page title", design: "main h1", built: ".page-title", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
      { name: "lead", design: "main > p", built: ".as-lead", props: ["fontSize", "lineHeight", "color", "marginTop", "maxWidth"] },
      { name: "verified notice", design: "main > div[role='status']", built: ".as-ok", props: ["backgroundColor", "color", "borderTopLeftRadius", "paddingTop", "paddingLeft", "marginTop"] },
      { name: "verified wording", design: "main > div[role='status'] > span:last-child", built: ".as-ok > span:last-child", props: ["fontSize", "fontWeight", "lineHeight", "color"] },
      { name: "card", design: "section.card", built: "section.card", props: ["backgroundColor", "borderTopLeftRadius", "borderTopColor", "paddingTop", "paddingLeft", "boxShadow"] },
      { name: "card heading", design: "section.card .h2", built: "section.card .h2", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
      { name: "help", design: "section[aria-labelledby='ad-h'] .help", built: "section[aria-labelledby='ad-h'] .help", props: ["fontSize", "color", "lineHeight"] },
      { name: "table heading", design: ".t thead th", built: ".t thead th", props: ["backgroundColor", "fontSize", "fontWeight", "letterSpacing", "textTransform", "color", "paddingTop", "paddingLeft"] },
      { name: "advisor name", design: ".t tbody th div div:first-child", built: ".t tbody .row-title", props: ["fontSize", "fontWeight", "color"] },
      { name: "advisor line", design: ".t tbody th div div:last-child", built: ".t tbody .as-row-line", props: ["fontSize", "color"] },
      { name: "shown label", design: ".t tbody td:nth-child(2) div > span", built: ".t tbody .as-contact-label", props: ["fontSize", "fontWeight", "color"] },
      { name: "status pill", design: ".t tbody td:nth-child(4) span", built: ".t tbody td:nth-child(4) .pill", props: ["fontSize", "fontWeight", "paddingLeft", "borderTopLeftRadius"] },
      { name: "edit button", design: ".t .iconbtn", built: ".t .iconbtn", props: ["width", "height", "borderTopLeftRadius", "color"] },
      { name: "label", design: "label[for='iv-name']", built: "label[for='iv-name']", props: ["fontSize", "fontWeight", "color"] },
      { name: "field", design: "#iv-name", built: "#iv-name", props: ["borderTopColor", "borderTopLeftRadius", "fontSize", "color", "minHeight"] },
      { name: "accent button", design: "main header button", built: ".page-head .btn-primary", props: ["backgroundColor", "color", "minHeight", "borderTopLeftRadius", "fontSize", "fontWeight", "paddingLeft"] },
      { name: "switch row name", design: "section[aria-labelledby='bd-h'] .sw + div > div:first-child", built: "section[aria-labelledby='bd-h'] .ss-row-title", props: ["fontSize", "fontWeight", "color"] },
      { name: "switch row note", design: "section[aria-labelledby='bd-h'] .sw + div > div:last-child", built: "section[aria-labelledby='bd-h'] .ss-row-note", props: ["fontSize", "color", "lineHeight"] },
      { name: "can list", design: "section[aria-labelledby='wa-h'] ul", built: ".as-can", props: ["fontSize", "lineHeight", "color", "paddingLeft", "marginTop"] },
      { name: "page address", design: "section[aria-labelledby='pa-h'] > div", built: ".as-address", props: ["fontSize", "fontWeight", "color", "marginTop"] },
      ...sw,
    ];
    await expectToMatchDesign(page, browser, "AdvisorsSetup.dc.html", parts);
  });

  test("AdvisorsSetup.dc.html, locked until verified", async ({ page, browser }) => {
    await signIn(page, "alice@e2e.test");
    await open(page, "/dashboard/alpha/trusted-advisors");
    const parts: DesignPart[] = [
      { name: "locked card", design: "section.card[aria-labelledby='lk-h']", built: ".as-lock", props: ["maxWidth", "marginTop", "paddingTop", "borderTopLeftRadius"] },
      { name: "padlock", design: "section.card[aria-labelledby='lk-h'] span", built: ".as-lock-icon", props: ["width", "height", "backgroundColor", "color", "borderTopLeftRadius"] },
      { name: "locked help", design: "section.card[aria-labelledby='lk-h'] .help", built: ".as-lock-help", props: ["fontSize", "color", "lineHeight"] },
      { name: "ask button", design: "section.card[aria-labelledby='lk-h'] button", built: ".as-lock-row .btn-primary", props: ["backgroundColor", "color", "minHeight", "fontSize", "fontWeight"] },
      { name: "closed screen", design: "div[aria-disabled]", built: ".as-closed", props: ["opacity", "pointerEvents"] },
    ];
    await expectToMatchDesign(page, browser, "AdvisorsSetup.dc.html", parts, "main h1", async (design) => {
      // The drawing opens verified; its locked state, as its LOGIC block sets it, is shown by hand.
      await design.evaluate(() => {
        (document.querySelector("section.card[aria-labelledby='lk-h']") as HTMLElement).style.display = "block";
        const closed = document.querySelector("div[aria-disabled]") as HTMLElement;
        closed.style.opacity = ".35";
        closed.style.pointerEvents = "none";
      });
    });
  });

  test("TrustedAdvisors.dc.html", async ({ browser }) => {
    const guest = await visitor(browser);
    await guest.goto(at("mike", "/trusted-advisors"));
    const parts: DesignPart[] = [
      { name: "header link", design: "header a[href='TrustedAdvisors.dc.html']", built: ".ta-head-link", props: ["fontSize", "fontWeight", "color", "minHeight"] },
      { name: "pill", design: ".sec-hero .g2 > div:first-child > div:first-child", built: ".ta-hero-grid .ta-pill", props: ["backgroundColor", "color", "fontSize", "fontWeight", "letterSpacing", "textTransform", "borderTopLeftRadius", "paddingLeft"] },
      { name: "title", design: "h1", built: ".ta-h1", props: ["fontSize", "fontWeight", "color", "lineHeight", "letterSpacing"] },
      { name: "headline", design: ".sec-hero .g2 > div:first-child > p:first-of-type", built: ".ta-headline", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
      { name: "lead", design: ".sec-hero .g2 > div:first-child > p:last-of-type", built: ".ta-lead", props: ["fontSize", "color", "lineHeight"] },
      { name: "group card", design: ".sec-hero .g2 > div:last-child", built: ".ta-group-card", props: ["paddingTop", "borderTopLeftRadius", "borderTopColor", "backgroundColor"] },
      { name: "section heading", design: "#advisors h2", built: "#advisors .ta-h2", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
      { name: "why card", design: ".g3 > div", built: ".ta-why", props: ["paddingTop", "paddingLeft", "borderTopLeftRadius", "boxShadow", "backgroundColor"] },
      { name: "chosen filter", design: "[aria-pressed='true']", built: ".ta-chip[aria-current='true']", props: ["backgroundColor", "color", "fontSize", "fontWeight", "minHeight", "borderTopLeftRadius", "paddingLeft"] },
      { name: "filter", design: "[aria-pressed='false']", built: ".ta-chip:not([aria-current])", props: ["backgroundColor", "color", "borderTopColor"] },
      { name: "advisor card", design: "#advisors .g3 > div", built: ".ta-card", props: ["backgroundColor", "borderTopLeftRadius", "borderTopColor", "paddingTop", "boxShadow"] },
      { name: "photo ring", design: "#advisors .g3 > div > div:first-child > div:first-child", built: ".ta-card-photo", props: ["width", "height", "borderTopWidth", "borderTopColor"] },
      { name: "profession tag", design: "#advisors .g3 > div > div:first-child span", built: ".ta-card .ta-tag", props: ["backgroundColor", "color", "fontSize", "fontWeight", "paddingLeft"] },
      { name: "advisor name", design: "#advisors .g3 > div h3", built: ".ta-card h3", props: ["fontSize", "fontWeight", "color"] },
      { name: "card button", design: "#advisors .g3 > div a.btn", built: ".ta-card-actions .ta-btn", props: ["minHeight", "fontSize", "fontWeight", "borderTopLeftRadius", "paddingLeft"] },
      { name: "form card", design: "#intro .g2 > div:last-child", built: "#intro .ta-form-card", props: ["backgroundColor", "borderTopLeftRadius", "paddingTop", "boxShadow"] },
      { name: "form label", design: "label[for='i-name']", built: "label[for='i-name']", props: ["fontSize", "fontWeight", "color"] },
      { name: "form field", design: "#i-name", built: "#i-name", props: ["minHeight", "borderTopColor", "borderTopLeftRadius", "fontSize"] },
      { name: "submit", design: "#intro button.btn", built: ".ta-submit", props: ["backgroundColor", "color", "minHeight", "fontSize", "fontWeight", "borderTopLeftRadius"] },
      { name: "footer", design: "footer", built: ".ta-foot", props: ["backgroundColor", "color", "fontSize", "paddingTop"] },
    ];
    await expectToMatchDesign(guest, browser, "TrustedAdvisors.dc.html", parts, "h1");
    await guest.context().close();
  });

  test("AdvisorProfile.dc.html", async ({ browser }) => {
    const guest = await visitor(browser);
    await guest.goto(at("mike", "/trusted-advisors/ann-adams"));
    const parts: DesignPart[] = [
      { name: "all advisors link", design: ".sec-hero .g2 > div:first-child > a", built: ".ta-all", props: ["fontSize", "fontWeight", "color", "minHeight"] },
      { name: "title", design: "h1", built: ".ta-profile-h1", props: ["fontSize", "fontWeight", "color", "lineHeight", "letterSpacing"] },
      { name: "title and firm", design: "h1 + div", built: ".ta-profile-role", props: ["fontSize", "fontWeight"] },
      { name: "line", design: "h1 + div + p", built: ".ta-profile-line", props: ["fontSize", "lineHeight", "color"] },
      { name: "member of", design: "h1 + div + p + div", built: ".ta-member-of", props: ["borderTopLeftRadius", "paddingTop", "paddingLeft", "backgroundColor", "maxWidth"] },
      { name: "photo frame", design: ".sec-hero .g2 > div:last-child > div", built: ".ta-photo", props: ["borderTopLeftRadius", "borderTopWidth", "borderTopColor"] },
      { name: "section heading", design: "section:nth-of-type(2) h2", built: "#ta-helps-h", props: ["fontSize", "fontWeight", "color"] },
      { name: "about", design: "section:nth-of-type(2) .g2 > div:first-child > p", built: ".ta-para", props: ["fontSize", "lineHeight", "color"] },
      { name: "service", design: "section:nth-of-type(2) ul li", built: ".ta-services li", props: ["fontSize", "lineHeight", "color", "gap"] },
      { name: "referral", design: "section:nth-of-type(2) .g2 > div:last-child", built: ".ta-referral", props: ["backgroundColor", "borderTopLeftRadius", "paddingTop", "paddingLeft"] },
      { name: "referral term", design: "dt", built: ".ta-referral dt", props: ["fontSize", "fontWeight", "letterSpacing", "textTransform", "color"] },
      { name: "referral value", design: "dd", built: ".ta-referral dd", props: ["fontSize", "color"] },
      { name: "resource", design: "a[href='#resource']", built: ".ta-res", props: ["paddingTop", "paddingLeft", "gap"] },
      { name: "resource title", design: "a[href='#resource'] span span:first-child", built: ".ta-res-title", props: ["fontSize", "fontWeight", "color"] },
      { name: "quote", design: ".wrap[style*='860px'] p", built: ".ta-quote p", props: ["fontSize", "fontWeight", "lineHeight", "color"] },
      { name: "contact title", design: "#contact h3", built: "#contact .ta-form-title", props: ["fontSize", "fontWeight", "color"] },
      { name: "contact label", design: "a[href='#contact-detail'] span span:first-child", built: ".ta-contact-label", props: ["fontSize", "fontWeight", "color"] },
      { name: "contact value", design: "a[href='#contact-detail'] span span:last-child", built: ".ta-contact-value", props: ["fontSize", "fontWeight", "color"] },
      { name: "book", design: "a[href='#book']", built: ".ta-book", props: ["backgroundColor", "color", "minHeight", "fontSize", "fontWeight", "marginTop"] },
    ];
    await expectToMatchDesign(guest, browser, "AdvisorProfile.dc.html", parts, "h1");
    await guest.context().close();
  });

  test("AdvisorSignIn.dc.html", async ({ page, browser }) => {
    await page.goto("/advisor/sign-in?site=mike");
    const parts: DesignPart[] = [
      { name: "brand", design: "section.sec-hero a", built: ".auth-brand", props: ["color", "gap"] },
      { name: "brand name", design: "section.sec-hero a span", built: ".auth-brand span", props: ["fontSize", "fontWeight", "letterSpacing"] },
      { name: "vistage plate", design: "section.sec-hero div:has(> img[alt='Vistage'])", built: ".auth-vistage > div", props: ["backgroundColor", "borderTopLeftRadius", "paddingTop", "paddingLeft"] },
      { name: "vistage logo", design: "section.sec-hero img[alt='Vistage']", built: ".auth-vistage img", props: ["width"] },
      { name: "title", design: "h1", built: ".auth-h1", props: ["fontSize", "fontWeight", "color", "lineHeight", "marginTop"] },
      { name: "lead", design: "h1 + p", built: ".auth-lead", props: ["fontSize", "color", "lineHeight"] },
      { name: "card", design: "main > div", built: ".auth-card", props: ["backgroundColor", "borderTopLeftRadius", "paddingTop", "boxShadow"] },
      { name: "card title", design: "main h2", built: ".auth-card h2", props: ["fontSize", "fontWeight", "color"] },
      { name: "first time", design: "main div[style*='border-top']", built: ".auth-foot", props: ["fontSize", "color", "paddingTop"] },
    ];
    await expectToMatchDesign(page, browser, "AdvisorSignIn.dc.html", parts, "h1");
  });

  test("AdvisorDashboard.dc.html", async ({ browser }) => {
    const ann = await person(browser, "ann@e2e.test");
    const parts: DesignPart[] = [
      { name: "current link", design: ".nav a[aria-current='page']", built: ".dash .nav a[aria-current='page']", props: ["backgroundColor", "color", "fontSize", "fontWeight", "minHeight"] },
      { name: "link", design: ".nav a:not([aria-current])", built: ".dash .nav a:not([aria-current])", props: ["fontSize", "fontWeight", "color", "minHeight"] },
      { name: "kicker", design: "main header > div > div", built: ".page-kicker", props: ["fontSize", "fontWeight", "color"] },
      { name: "title", design: "main h1", built: ".page-title", props: ["fontSize", "fontWeight", "color"] },
      { name: "save", design: "main header button", built: ".page-head .btn-primary", props: ["backgroundColor", "color", "minHeight", "fontSize", "fontWeight"] },
      { name: "note", design: "main > div[role='status']", built: ".ap-status", props: ["backgroundColor", "color", "fontSize", "fontWeight", "paddingTop", "paddingLeft", "borderTopLeftRadius", "marginTop"] },
      { name: "card", design: "section.card", built: "section.card", props: ["backgroundColor", "borderTopLeftRadius", "paddingTop", "boxShadow"] },
      { name: "label", design: "label[for='ad-name']", built: "label[for='ad-name']", props: ["fontSize", "fontWeight", "color"] },
      { name: "field", design: "#ad-name", built: "#ad-name", props: ["minHeight", "borderTopColor", "borderTopLeftRadius", "fontSize"] },
      { name: "photo", design: "section.card div:has(> [data-picture-slot])", built: ".ap-photo", props: ["width", "height", "borderTopWidth", "borderTopColor"] },
      { name: "contact switch", design: "div[aria-disabled]", built: ".ap-switch", props: ["backgroundColor", "borderTopLeftRadius", "paddingTop", "paddingLeft", "marginTop"] },
      { name: "visitor box", design: "div[style*='dashed']", built: ".ap-sees", props: ["borderTopStyle", "borderTopColor", "borderTopLeftRadius", "paddingTop", "paddingLeft"] },
      { name: "visitor label", design: "div[style*='dashed'] span span:first-child", built: ".ap-sees-label", props: ["fontSize", "fontWeight", "color"] },
      { name: "visitor value", design: "div[style*='dashed'] span span:nth-child(2)", built: ".ap-sees-value", props: ["fontSize", "fontWeight", "color"] },
      { name: "live", design: "#yp-h + span", built: "#yp-h + .pill", props: ["backgroundColor", "color", "fontSize", "fontWeight"] },
      { name: "address", design: "section[aria-labelledby='yp-h'] > div:nth-child(2)", built: ".ap-page-address", props: ["fontSize", "fontWeight", "color", "marginTop"] },
      ...sw,
    ];
    await expectToMatchDesign(ann, browser, "AdvisorDashboard.dc.html", parts);
    await ann.context().close();
  });
});
