import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_PORT } from "../../playwright.config";
import { acceptDialogs, answered, e2eDb, expectAccessible, expectNoSidewaysScroll, fakeServices, open, signIn, slackRefuses } from "./helpers";

/**
 * Slack alerts, end to end, on "alpharetta": Clarence the chair, Laird his
 * co-chair and Abeera their assistant, with a published January 19
 * meeting page that sends its requests to all three. Slack starts switched
 * off. Runs in order; each test builds on the one before.
 */
test.describe.configure({ mode: "serial" });

const PROFILE = "/dashboard/alpharetta/profile";
const BOARD = "/dashboard/alpharetta/leads";
const MEETING = `http://alpharetta.localhost:${E2E_PORT}/meetings/january-19`;

async function switchSlack(browser: Browser, on: boolean) {
  const admin = await browser.newContext();
  const owner = await admin.newPage();
  await signIn(owner, "owner@e2e.test");
  await open(owner, "/admin/sites");
  const feature = owner.getByRole("switch", { name: "Connect Slack for alpharetta.localhost" });
  if ((await feature.getAttribute("aria-checked")) !== String(on)) await answered(owner, () => feature.click());
  await expect(feature).toHaveAttribute("aria-checked", String(on));
  await expect(feature).not.toHaveAttribute("data-busy", "true");
  await admin.close();
}

async function requestSeat(page: Page, name: string, email: string) {
  await page.goto(MEETING);
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Mobile phone").fill("(404) 555-0100");
  await page.getByLabel("Company").fill("Guest Co");
  await page.getByLabel("Title").fill("Chief Executive");
  await page.getByLabel("Number of employees").selectOption("11 to 50");
  await page.getByLabel("Annual revenue").selectOption("$5M to $20M");
  await page.getByLabel(/Anything we should know/).fill("Call my cell after five.");
  await page.getByLabel("I agree to be contacted about this meeting.").check();
  await page.getByRole("button", { name: "Request my seat" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Request received" })).toBeVisible();
}

const slackRow = (page: Page) => page.locator('[data-integration="slack"]');

/** A box is saved once a fresh copy of the board shows it the same way. */
async function savedAs(page: Page, checked: boolean) {
  await expect(async () => {
    await page.reload();
    const box = page.locator("[data-slack-board]").getByLabel("Guest requests");
    await expect(box).toBeEnabled({ timeout: 2_000 });
    expect(await box.isChecked()).toBe(checked);
  }).toPass({ timeout: 15_000 });
}

test("with Slack switched off, the site's dashboard shows nothing of it and the addresses refuse", async ({ page, browser }) => {
  // The file starts from a site that has never had Slack, however often it runs.
  const site = `(select id from sites where slug = 'alpharetta')`;
  await e2eDb().query(`delete from site_integrations where integration_key = 'slack' and site_id = ${site}`);
  await e2eDb().query(`delete from site_slack where site_id = ${site}`);
  await e2eDb().query(`delete from public_form_hits where site_id = ${site}`);
  await e2eDb().query(`delete from lead_events where site_id = ${site}`);
  await e2eDb().query(`delete from leads where site_id = ${site}`);
  await e2eDb().query(`update site_members set capabilities = null where user_id = (select id from users where email = 'abeera@e2e.test')`);
  await switchSlack(browser, false);
  for (const email of ["laird@e2e.test", "abeera@e2e.test", "clarence@e2e.test"]) await signIn(page, email);

  await open(page, PROFILE);
  await expect(page.getByRole("heading", { level: 2, name: "4. Integrations" })).toBeVisible();
  await expect(page.locator('[data-integration="sendgrid"]')).toBeVisible();
  await expect(slackRow(page)).toHaveCount(0);
  await expect(page.getByText("Slack", { exact: false })).toHaveCount(0);

  await open(page, BOARD);
  await expect(page.getByRole("heading", { level: 2, name: "Email when someone new arrives" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Also post to Slack" })).toHaveCount(0);
  await expect(page.getByText("Slack", { exact: false })).toHaveCount(0);

  // Connect Slack is an address of its own, not a page: it answers "not found" and sends nobody to Slack.
  const start = await page.request.get("/integrations/slack/start?site=alpharetta", { maxRedirects: 0 });
  expect(start.status()).toBe(404);
});

test("a chair connects Slack on Slack's own screen, and an assistant sees it without its key", async ({ page, browser, request }) => {
  await switchSlack(browser, true);
  await signIn(page, "clarence@e2e.test");
  await open(page, PROFILE);
  const row = slackRow(page);
  await expect(row.getByRole("heading", { level: 3, name: "Slack" })).toBeVisible();
  await expect(row.getByText("Not connected", { exact: true })).toBeVisible();
  await expect(row.getByText("Slack asks which channel to post in. Choose one.")).toBeVisible();

  // The stand-in Slack comes straight back, as if the chair had chosen #new-guests and pressed Allow.
  await row.getByRole("link", { name: "Connect Slack" }).click();
  await page.waitForURL(/\/dashboard\/alpharetta\/profile\?slack=connected/);
  await expect(row.getByText("Slack is connected. A first message was posted in #new-guests.")).toBeVisible();
  await expect(row.getByText("Connected", { exact: true })).toBeVisible();
  await expect(row.getByText("Posting to #new-guests in Fake Workspace.")).toBeVisible();
  await expect(row.locator(".integration-key")).toHaveText(/^Webhook ending in \w{4} · connected on /);
  const hello = (await fakeServices(request)).slackPosts.at(-1);
  expect(hello?.text).toContain("CEO Advisory Group is connected to this channel. New people on Alpharetta CEO Group's Guests &amp; leads board will be posted here.");

  await row.getByRole("button", { name: "Send a test message" }).click();
  await expect(row.getByRole("status")).toHaveText("The test message was posted. Check the channel in Slack.");
  expect((await fakeServices(request)).slackPosts.at(-1)?.text).toContain("This is a test message from CEO Advisory Group.");
  await expect(row.locator("[data-slack-last-post=sent]")).toBeVisible();
  await expectAccessible(page);

  // An assistant given Profile & integrations sees that Slack is connected, and no key or control.
  await e2eDb().query(
    `update site_members set capabilities = array['site.settings','meetings.edit','leads.work']
     where user_id = (select id from users where email = 'abeera@e2e.test')`,
  );
  const assistant = await browser.newContext();
  const abeera = await assistant.newPage();
  await signIn(abeera, "abeera@e2e.test");
  await open(abeera, PROFILE);
  const seen = slackRow(abeera);
  await expect(seen.getByText("Connected", { exact: true })).toBeVisible();
  await expect(seen.locator(".integration-key")).toHaveText(/^Connected on /);
  await expect(seen.getByRole("button")).toHaveCount(0);
  await expect(seen.getByRole("link")).toHaveCount(0);
  await expect(seen.getByText("Webhook ending in")).toHaveCount(0);
  await assistant.close();
});

test("a guest request on the January 19 meeting page posts one message and still emails Clarence, Laird and Abeera", async ({ page, request }) => {
  const before = await fakeServices(request);
  await requestSeat(page, "Gia Guest", "gia@example.com");

  const after = await fakeServices(request);
  const emails = after.sent.slice(before.sent.length).filter((mail) => mail.subject === "New guest request: Gia Guest").map((mail) => mail.to).sort();
  expect(emails).toEqual(["abeera@e2e.test", "clarence@e2e.test", "laird@e2e.test"]);
  const posts = after.slackPosts.slice(before.slackPosts.length);
  expect(posts).toHaveLength(1);
  const [post] = posts;
  expect(post.text).toContain("*New guest request: Gia Guest*");
  expect(post.text).toContain("Company: Guest Co");
  expect(post.text).toContain("Came from: Group meeting page · Leading through a slow year, ");
  expect(post.text).toContain("January 19,");
  expect(post.text).toContain("Group: Chief Executive");
  expect(post.text).toMatch(new RegExp(`<http://localhost:${E2E_PORT}/dashboard/alpharetta/leads\\?person=[0-9a-f-]{36}\\|Open their card on Guests &amp; leads>`));
  for (const kept of ["gia@example.com", "555-0100", "Call my cell", "11 to 50"]) expect(JSON.stringify(post)).not.toContain(kept);

  // The link opens the person's card on the board.
  await signIn(page, "clarence@e2e.test");
  const link = /<(http[^|]+)\|/.exec(post.text)![1];
  await page.goto(link);
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Gia Guest" })).toBeVisible();
});

test("Also post to Slack sits beside the email boxes, and an unticked kind is emailed but not posted", async ({ page, request }) => {
  await signIn(page, "laird@e2e.test");
  await open(page, BOARD);
  const card = page.locator("[data-slack-board]");
  await expect(card.getByRole("heading", { level: 2, name: "Also post to Slack" })).toBeVisible();
  const boxes = card.getByRole("checkbox");
  await expect(boxes).toHaveCount(4);
  for (const label of ["Guest requests", "CEO interview requests", "Event sign-ups", "Introduction requests"]) {
    await expect(card.getByLabel(label)).toBeChecked();
  }
  await expect(card.getByText("Posted to #new-guests", { exact: false })).toBeVisible();
  await expectAccessible(page);
  await expectNoSidewaysScroll(page);

  await card.getByLabel("Guest requests").uncheck();
  await savedAs(page, false);

  const before = await fakeServices(request);
  const visitor = await page.context().browser()!.newPage();
  await requestSeat(visitor, "Quiet Guest", "quiet@example.com");
  await visitor.close();
  const after = await fakeServices(request);
  expect(after.sent.slice(before.sent.length).filter((mail) => mail.subject === "New guest request: Quiet Guest")).toHaveLength(3);
  expect(after.slackPosts.length).toBe(before.slackPosts.length);

  await page.locator("[data-slack-board]").getByLabel("Guest requests").check();
  await savedAs(page, true);
});

test("a post Slack refuses is shown as Last post failed with the reason, and the email still goes", async ({ page, request }) => {
  await slackRefuses(request, "channel_is_archived");
  try {
    const before = await fakeServices(request);
    await requestSeat(page, "Archie Guest", "archie@example.com");
    const after = await fakeServices(request);
    expect(after.sent.slice(before.sent.length).filter((mail) => mail.subject === "New guest request: Archie Guest")).toHaveLength(3);
    expect(after.slackPosts.length).toBe(before.slackPosts.length);
  } finally {
    await slackRefuses(request, null);
  }

  await signIn(page, "clarence@e2e.test");
  await open(page, PROFILE);
  const failed = slackRow(page).locator("[data-slack-last-post=failed]");
  await expect(failed).toContainText("Last post failed");
  await expect(failed).toContainText("The channel has been archived in Slack. The email still went out.");
  await expectAccessible(page);
});

test("a chair can paste a webhook address instead, which is tested first, and disconnect", async ({ page, request }) => {
  acceptDialogs(page);
  await signIn(page, "clarence@e2e.test");
  await open(page, PROFILE);
  const row = slackRow(page);
  await row.getByRole("button", { name: "Disconnect" }).click();
  await expect(row.getByRole("status")).toHaveText("Slack is disconnected. Nothing more will be posted.");
  await expect(row.getByText("Not connected", { exact: true })).toBeVisible();
  expect((await fakeServices(request)).calls.some((call) => call.startsWith("slack.revoke"))).toBe(true);

  await row.getByRole("button", { name: "Paste a webhook address" }).click();
  const field = row.getByLabel("Slack webhook address");
  await field.fill("https://example.com/not-slack");
  await row.getByRole("button", { name: "Test and save" }).click();
  await expect(row.getByRole("alert")).toHaveText("That is not a Slack webhook address. It starts with https://hooks.slack.com/services/.");
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expectAccessible(page);

  // Made up, and put together from its parts so no whole one sits in the code.
  await field.fill(["https://hooks.slack.com/services", "T0ALPHA01", "B0ALPHA01", "pastedSecretAbcd9876"].join("/"));
  await row.getByRole("button", { name: "Test and save" }).click();
  await expect(row.getByRole("status")).toHaveText("Slack is connected. A first message was posted in the channel.");
  await expect(row.getByText("Posting to the channel chosen when the webhook was made in Slack.")).toBeVisible();
  await expect(row.locator(".integration-key")).toHaveText(/^Webhook ending in 9876 · connected on /);
  // Nothing on the page holds the address itself.
  expect(await page.content()).not.toContain("pastedSecret");
  expect((await fakeServices(request)).slackPosts.at(-1)?.webhookLast4).toBe("9876");
});
