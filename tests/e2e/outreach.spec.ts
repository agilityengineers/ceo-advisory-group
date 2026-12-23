import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_ENV, E2E_PORT } from "../../playwright.config";
import { acceptDialogs, expectAccessible, expectNotFound, expectToMatchDesign, fakeServices, open, signIn, type DesignPart } from "./helpers";

/**
 * Add-ons and Chair outreach, end to end: a chair's Add-ons page and
 * "Ask about this", the super admin's add-on switches, the chairs list,
 * each kind of message, and the three links in a message (join, feedback
 * and unsubscribe). Runs in order; each test builds on the one before.
 * No test calls a real mail service: the stand-in keeps what was "sent".
 */
test.describe.configure({ mode: "serial" });

const OUTREACH = "/admin/outreach";
const APP = `http://localhost:${E2E_PORT}`;

/** The last message to an address, and the links in it. */
async function mailTo(page: Page, email: string) {
  const sent = (await fakeServices(page.request)).sent.filter((mail) => mail.to === email);
  const mail = sent.at(-1);
  const link = (purpose: string) => mail?.text?.match(new RegExp(`${APP}/outreach/${purpose}/[A-Za-z0-9_-]+`))?.[0] ?? null;
  return { mail, count: sent.length, join: link("join"), feedback: link("feedback"), unsubscribe: link("unsubscribe") };
}

/** A visitor with no session, as a chair opening a link from their email. */
async function visitor(browser: Browser, width = 1440) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  return context.newPage();
}

function row(page: Page, name: string) {
  return page.locator(`tr[data-chair="${name}"]`);
}

async function reviewAndSend(page: Page, count: string) {
  await page.getByRole("button", { name: "Review and send" }).click();
  const review = page.getByRole("dialog", { name: "Review and send" });
  await expect(review).toBeVisible();
  await expect(review).toContainText(`goes to ${count}`);
  await review.getByRole("button", { name: `Send to ${count}` }).click();
  await expect(review).toBeHidden();
}

let patJoin = "";
let patFeedback = "";
let quinnUnsubscribe = "";

test("a chair sees their Add-ons page and asks about an add-on", async ({ page, request }) => {
  await signIn(page, "alice@e2e.test");
  await open(page, "/dashboard/alpha/add-ons");
  await expect(page.getByRole("heading", { level: 1, name: "Add-ons" })).toBeVisible();
  await expect(page.locator(".page-kicker")).toHaveText("alpha.localhost");
  await expect(page.getByText("Super admin only")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Edit add-ons" })).toHaveCount(0);
  await expect(page.locator(".ao-card h2")).toHaveText(["The Authority Desk", "Premium Leads", "Insta Newsletter", "Call Flow Tracker"]);

  const desk = page.locator('[data-add-on="The Authority Desk"]');
  await expect(desk.getByRole("img", { name: "The Authority Desk website" })).toBeVisible();
  const visit = desk.getByRole("link", { name: /Visit authority-desk\.com/ });
  await expect(visit).toHaveAttribute("href", "https://authority-desk.com/");
  await expect(visit).toHaveAttribute("target", "_blank");
  await expect(visit).toHaveAttribute("rel", "noopener noreferrer");
  // No logo yet, and Call Flow Tracker has no picture: the drawn boxes show.
  await expect(desk.locator(".ao-logo")).toHaveText("Logo");
  await expect(page.locator('[data-add-on="Call Flow Tracker"] .ao-pic')).toHaveText("Picture of Call Flow Tracker");

  const before = (await fakeServices(request)).sent.length;
  await desk.getByRole("button", { name: "Ask about this" }).click();
  await expect(desk.getByRole("status")).toHaveText("Sent. The CEO Advisory Group team will be in touch by email.");
  const sent = (await fakeServices(request)).sent.slice(before);
  expect(sent.map((mail) => [mail.to, mail.from, mail.replyTo, mail.subject])).toEqual([
    ["owner@e2e.test", "noreply@localhost", "alice@e2e.test", "alice@e2e.test asked about The Authority Desk"],
  ]);
  expect(sent[0].text).toContain("Site: Alpha CEO Group");
  expect(sent[0].text).toContain("Address: alpha.localhost");
  expect(sent[0].text).toContain("Role: Chair");

  // Once a day per add-on.
  await page.reload();
  await page.waitForLoadState("networkidle");
  await desk.getByRole("button", { name: "Ask about this" }).click();
  await expect(desk.getByRole("status")).toHaveText("You already asked about this today. The team will be in touch by email.");
  expect((await fakeServices(request)).sent.length).toBe(before + 1);
});

test("the super admin's view of an Add-ons page links to editing them, and other people get not found", async ({ page }) => {
  await signIn(page, "owner@e2e.test");
  await open(page, "/dashboard/alpha/add-ons");
  await expect(page.locator(".ao-admin-label")).toHaveText("Super admin only");
  await expect(page.getByRole("link", { name: "Edit add-ons" })).toHaveAttribute("href", "/admin/outreach#brands");

  await signIn(page, "amy@e2e.test");
  await expectNotFound(page, "/dashboard/alpha/add-ons");
  await signIn(page, "bob@e2e.test");
  await expectNotFound(page, "/dashboard/alpha/add-ons");
});

test("an add-on switched off disappears, and one for chairs who gave feedback shows only to that site", async ({ page, browser }) => {
  // Bob has signed in above, so his chair membership exists.
  await signIn(page, "owner@e2e.test");
  await open(page, OUTREACH);
  const brands = page.locator("#brands");
  const newsletter = brands.getByRole("switch", { name: "Promote Insta Newsletter to chairs" });
  await newsletter.click();
  await expect(newsletter).not.toBeChecked();
  await expect(brands.locator(".co-tile-name")).toHaveText(["The Authority Desk", "Premium Leads", "Call Flow Tracker"]);
  await brands.getByLabel("Who sees Premium Leads").selectOption({ label: "Chairs who gave feedback" });
  await expect(page.locator("#co-brands-said")).toContainText("Premium Leads");

  // Bob is on the list, moved to Gave feedback by hand.
  await page.getByRole("button", { name: "Add a chair" }).click();
  const add = page.getByRole("dialog", { name: "Add a chair" });
  await add.getByLabel("Name").fill("Bob Chair");
  await add.getByLabel("Email address").fill("bob@e2e.test");
  await add.getByRole("button", { name: "Add chair" }).click();
  await expect(row(page, "Bob Chair")).toBeVisible();
  await expect(row(page, "Bob Chair").locator(".pill")).toHaveText("Joined");
  await page.getByRole("button", { name: "More for Bob Chair" }).click();
  const more = page.getByRole("dialog", { name: "More for Bob Chair" });
  await more.getByRole("button", { name: "Gave feedback" }).click();
  await expect(more).toBeHidden();
  await expect(row(page, "Bob Chair").locator(".pill")).toHaveText("Gave feedback");

  const alice = await (await browser.newContext()).newPage();
  await signIn(alice, "alice@e2e.test");
  await open(alice, "/dashboard/alpha/add-ons");
  await expect(alice.locator(".ao-card h2")).toHaveText(["The Authority Desk", "Call Flow Tracker"]);
  const bob = await (await browser.newContext()).newPage();
  await signIn(bob, "bob@e2e.test");
  await open(bob, "/dashboard/bravo/add-ons");
  await expect(bob.locator(".ao-card h2")).toHaveText(["The Authority Desk", "Premium Leads", "Call Flow Tracker"]);
  // An add-on the page does not list cannot be asked about.
  await bob.context().close();

  // Every add-on switched off: the preview and the page say so.
  for (const name of ["The Authority Desk", "Premium Leads", "Call Flow Tracker"]) {
    const control = brands.getByRole("switch", { name: `Promote ${name} to chairs` });
    await control.click();
    await expect(control).not.toBeChecked();
  }
  await expect(brands.locator(".co-tile-none")).toHaveText("No add-on is on, so the Add-ons page is empty.");
  await alice.reload();
  await expect(alice.getByText("No add-ons are available right now.")).toBeVisible();
  await expectAccessible(alice);
  await alice.context().close();

  // Back as they were, and Bob off the list.
  for (const name of ["The Authority Desk", "Premium Leads", "Insta Newsletter", "Call Flow Tracker"]) {
    const control = brands.getByRole("switch", { name: `Promote ${name} to chairs` });
    await control.click();
    await expect(control).toBeChecked();
  }
  await brands.getByLabel("Who sees Premium Leads").selectOption({ label: "Every chair who has joined" });
  await expect(page.locator("#co-brands-said")).toContainText("Premium Leads");
  acceptDialogs(page);
  await page.getByRole("button", { name: "More for Bob Chair" }).click();
  await page.getByRole("dialog", { name: "More for Bob Chair" }).getByRole("button", { name: "Remove from list" }).click();
  await expect(row(page, "Bob Chair")).toHaveCount(0);
});

test("the super admin edits an add-on and adds another, and every chair's page follows", async ({ page, browser }) => {
  await signIn(page, "owner@e2e.test");
  await open(page, OUTREACH);
  await page.getByRole("button", { name: "Add an add-on" }).click();
  const add = page.getByRole("dialog", { name: "Add an add-on" });
  await add.getByLabel("Name").fill("Board Builder");
  await add.getByLabel("Description").fill("Helps you find and keep good board members.");
  await add.getByLabel("Link").fill("http://boardbuilder.example/");
  await add.getByRole("button", { name: "Add add-on" }).click();
  await expect(add.getByText("Enter the add-on's full web address, starting with https://")).toBeVisible();
  await add.getByLabel("Link").fill("https://boardbuilder.example/");
  await add.getByLabel("Logo").setInputFiles({
    name: "logo.png",
    mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"),
  });
  await add.getByRole("button", { name: "Add add-on" }).click();
  await expect(add).toBeHidden();
  await expect(page.locator('#brands [data-add-on="Board Builder"]')).toBeVisible();

  await page.getByRole("button", { name: "Edit Board Builder" }).click();
  const edit = page.getByRole("dialog", { name: "Edit Board Builder" });
  await edit.getByLabel("Description").fill("Finds board members who fit.");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toBeHidden();
  await expect(page.locator('[data-add-on="Board Builder"] .co-brand-desc')).toHaveText("Finds board members who fit.");

  const alice = await (await browser.newContext()).newPage();
  await signIn(alice, "alice@e2e.test");
  await open(alice, "/dashboard/alpha/add-ons");
  const card = alice.locator('[data-add-on="Board Builder"]');
  await expect(card.getByRole("link", { name: /Visit boardbuilder\.example/ })).toBeVisible();
  await expect(card.locator(".ao-desc")).toHaveText("Finds board members who fit.");
  await expect(card.locator(".ao-logo img")).toHaveAttribute("src", /^\/files\//);
  await expect(card.locator(".ao-pic")).toHaveText("Picture of Board Builder");
  await alice.context().close();

  // Switched off again so the rest of the world is as drawn.
  const control = page.getByRole("switch", { name: "Promote Board Builder to chairs" });
  await control.click();
  await expect(control).not.toBeChecked();
});

test("the super admin adds a chair, imports a list and sends an invitation, one message to each chair", async ({ page }) => {
  await signIn(page, "owner@e2e.test");
  await open(page, OUTREACH);
  await page.getByRole("button", { name: "Add a chair" }).click();
  const add = page.getByRole("dialog", { name: "Add a chair" });
  await add.getByLabel("Name").fill("Pat Prospect");
  await add.getByLabel("Email address").fill("pat@prospect.test");
  await add.getByLabel("City").fill("Atlanta");
  await add.getByLabel("State").fill("GA");
  await add.getByRole("button", { name: "Add chair" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Pat Prospect is on your list at Invited." })).toBeVisible();
  const pat = row(page, "Pat Prospect");
  await expect(pat.locator(".co-sub")).toHaveText("pat@prospect.test · Atlanta, GA");
  await expect(pat.locator("td").nth(1)).toHaveText("None yet");

  await page.getByRole("button", { name: "Import a list" }).click();
  const importing = page.getByRole("dialog", { name: "Import a list" });
  await importing.getByLabel("CSV file").setInputFiles({
    name: "chairs.csv",
    mimeType: "text/csv",
    buffer: Buffer.from('name,email,city,state\n"<b>Quinn</b> Quest",quinn@prospect.test,Rome,GA\nPat Again,PAT@prospect.test,,\nNo Address,nope,,\n'),
  });
  await importing.getByRole("button", { name: "Import" }).click();
  await expect(importing.getByText("Added 1 chair. Skipped 2.")).toBeVisible();
  await expect(importing.getByRole("list", { name: "Lines skipped" }).getByRole("listitem")).toHaveText([
    "Line 3 is already on your list.",
    "Line 4 does not have a valid email address.",
  ]);
  await importing.getByRole("button", { name: "Done" }).click();
  // Text from the file is printed as it was written, never as markup.
  await expect(row(page, "<b>Quinn</b> Quest")).toBeVisible();
  await expect(page.locator(".co-chairs b")).toHaveCount(0);
  await expect(page.locator('.co-stage[data-stage="invited"] .co-stage-count')).toHaveText("2");

  // A reminder to Pat, and a first invitation to a new address.
  await pat.getByRole("link", { name: /Send a reminder/ }).click();
  await expect(page.getByRole("button", { name: "Invitation" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".co-chip")).toHaveText(["Pat Prospect"]);
  await page.getByLabel("Chairs to invite").fill("rae@prospect.test\nnot an address");
  const before = (await fakeServices(page.request)).sent.length;
  await page.getByRole("button", { name: "Review and send" }).click();
  const review = page.getByRole("dialog", { name: "Review and send" });
  await expect(review).toContainText("goes to 2 chairs, one message each.");
  await expect(review).toContainText("These lines are not email addresses and are left out: not an address");
  await expect(review.locator(".co-msg-plain")).toContainText("Hi Pat,");
  await review.getByRole("button", { name: "Send to 2 chairs" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Sent to 2 chairs." })).toContainText("1 new chair is on your list at Invited.");

  const sent = (await fakeServices(page.request)).sent.slice(before);
  expect(sent.map((mail) => mail.to).sort()).toEqual(["pat@prospect.test", "rae@prospect.test"]);
  for (const mail of sent) {
    expect(mail).toMatchObject({ from: "chair-invite@localhost", replyTo: "owner@e2e.test", subject: "A website platform built for Vistage chairs" });
    expect(mail.text).toMatch(new RegExp(`To get no more of these emails, unsubscribe here: ${APP}/outreach/unsubscribe/[A-Za-z0-9_-]+$`));
    expect(mail.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
  }
  const patMail = await mailTo(page, "pat@prospect.test");
  const raeMail = await mailTo(page, "rae@prospect.test");
  expect(patMail.mail?.text).toMatch(/^Hi Pat,/);
  expect(raeMail.mail?.text).toMatch(/^Hi there,/);
  expect(patMail.join).toBeTruthy();
  expect(patMail.join).not.toBe(raeMail.join);
  patJoin = patMail.join!;

  await expect(pat.locator("td").nth(1)).toHaveText(/^Invitation · /);
  await expect(row(page, "rae@prospect.test")).toBeVisible();

  // A test copy goes to the super admin alone.
  await page.getByRole("button", { name: "Send a test to myself" }).click();
  await expect(page.getByRole("status").filter({ hasText: "A test copy is on its way to owner@e2e.test." })).toBeVisible();
  expect((await mailTo(page, "owner@e2e.test")).mail?.subject).toBe("Test: A website platform built for Vistage chairs");
});

test("the chair joins through the join link, and gets a site of their own", async ({ page, browser }) => {
  const chair = await visitor(browser);
  await chair.goto(patJoin);
  await expect(chair.getByRole("heading", { name: "Thank you for trying it" })).toBeVisible();
  await expect(chair.getByText("CEO Advisory Group").first()).toBeVisible();
  await expectAccessible(chair);
  await chair.getByLabel("First name").fill("Pat");
  await chair.getByLabel("Last name").fill("Prospect");
  await chair.getByLabel("Site name").fill("Pat's CEO Group");
  await chair.getByLabel("Site address").fill("alpha");
  await chair.getByRole("button", { name: "Create my site" }).click();
  await expect(chair.getByText("Another site already uses that address. Choose another.")).toBeVisible();
  await expect(chair.getByLabel("First name")).toHaveValue("Pat");
  await chair.getByLabel("Site address").fill("patgroup");
  await chair.getByRole("button", { name: "Create my site" }).click();
  // On to set their password, on our own invitation page; here it leads to the test sign-in.
  await chair.waitForURL(/\/invite\/[A-Za-z0-9_-]{43}$/);
  await chair.getByRole("link", { name: "Continue" }).click();
  await chair.waitForURL(/\/sign-in\?invited=pat%40prospect\.test$/);
  expect((await mailTo(page, "pat@prospect.test")).mail?.subject).toBe("Your chair site is ready to set up");
  await chair.getByRole("button", { name: "Sign in" }).click();
  // A new chair begins with the guided set-up, which starts from the first and last name they gave.
  await chair.waitForURL(/\/dashboard\/patgroup\/get-started$/);
  await expect(chair.getByRole("heading", { level: 2, name: "About you" })).toBeVisible();
  await expect(chair.getByLabel("First name")).toHaveValue("Pat");
  await expect(chair.getByLabel("Last name")).toHaveValue("Prospect");

  // The link made one site; opening it again says so.
  await chair.goto(patJoin);
  await expect(chair.getByRole("heading", { name: "Your site is already made" })).toBeVisible();
  await chair.context().close();

  await signIn(page, "owner@e2e.test");
  await open(page, OUTREACH);
  await expect(row(page, "Pat Prospect").locator(".pill")).toHaveText("Joined");
  await open(page, "/admin/sites");
  await expect(page.getByRole("columnheader", { name: /patgroup\.localhost/ })).toBeVisible();
});

/** What the page itself says. The development server shows a "Rendering" badge of its own, now and then, with the same role. */
const saidTo = (chair: Page) => chair.locator("p[role='status']");

test("a feedback request and an add-on introduction go to the chairs picked, and feedback moves the chair", async ({ page, browser }) => {
  await signIn(page, "owner@e2e.test");
  await open(page, OUTREACH);
  await row(page, "Pat Prospect").getByRole("link", { name: /Ask for feedback/ }).click();
  await expect(page.getByRole("button", { name: "Feedback request" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Send to")).toHaveValue("picked");
  await expect(page.locator(".co-chip")).toHaveText(["Pat Prospect"]);
  await expect(page.getByLabel("Subject")).toHaveValue("How is your site working for you?");
  await reviewAndSend(page, "1 chair");
  const { feedback } = await mailTo(page, "pat@prospect.test");
  expect(feedback).toBeTruthy();
  patFeedback = feedback!;

  // Add-on introduction to every chair who has joined: Pat only.
  await page.getByRole("button", { name: "Add-on introduction" }).click();
  await page.getByLabel("Add-on to introduce").selectOption({ label: "Premium Leads" });
  await expect(page.getByLabel("Subject")).toHaveValue("Premium Leads: one more way to build your authority");
  await page.getByLabel("Send to").selectOption({ label: "Every chair who has joined" });
  await reviewAndSend(page, "1 chair");
  expect((await mailTo(page, "pat@prospect.test")).mail?.text).toContain("See how it works: premiumleads.ai");
  await expect(row(page, "Pat Prospect").locator("td").nth(1)).toHaveText(/^Add-on introduction · /);
  await expect(row(page, "Pat Prospect").locator("td").nth(2)).toHaveText("Premium Leads");

  // Pat answers the questions.
  const chair = await visitor(browser);
  await chair.goto(patFeedback);
  await expect(chair.getByRole("heading", { name: "How is your site working for you?" })).toBeVisible();
  await expectAccessible(chair);
  await chair.getByLabel("What made you decide to try the platform?").fill("A friend <b>told</b> me.");
  await chair.getByLabel("Which part have you used most?").fill("The meeting pages.");
  await chair.getByRole("button", { name: "Send" }).click();
  await expect(saidTo(chair)).toHaveText("Thank you. Your answers were sent. You can use the same link to change them.");
  await chair.context().close();

  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(row(page, "Pat Prospect").locator(".pill")).toHaveText("Gave feedback");
  await expect(row(page, "Pat Prospect").getByRole("link", { name: /Introduce an add-on/ })).toBeVisible();
  await page.getByRole("button", { name: "See answers" }).click();
  const answers = page.getByRole("dialog", { name: "Answers" });
  await expect(answers.getByRole("heading", { name: /Pat Prospect/ })).toBeVisible();
  await expect(answers.getByText("A friend <b>told</b> me.")).toBeVisible();
  await expect(answers.getByText("The meeting pages.")).toBeVisible();
  await expectAccessible(page);
});

test("unsubscribe works, from the page or the one-click address, and stops further sends", async ({ page, browser, request }) => {
  await signIn(page, "owner@e2e.test");
  await open(page, OUTREACH);
  await row(page, "<b>Quinn</b> Quest").getByRole("link", { name: /Send a reminder/ }).click();
  await reviewAndSend(page, "1 chair");
  quinnUnsubscribe = (await mailTo(page, "quinn@prospect.test")).unsubscribe!;
  expect(quinnUnsubscribe).toBeTruthy();

  const chair = await visitor(browser);
  await chair.goto(quinnUnsubscribe);
  await expect(chair.getByRole("heading", { name: "Unsubscribe" })).toBeVisible();
  await expectAccessible(chair);
  await chair.getByRole("button", { name: "Unsubscribe" }).click();
  await expect(saidTo(chair)).toHaveText("You are unsubscribed. You will get no more emails about this platform.");
  await chair.context().close();

  // A mail program's own button posts to the one-click address.
  const rae = (await mailTo(page, "rae@prospect.test")).mail!;
  const oneClick = rae.headers!["List-Unsubscribe"].slice(1, -1);
  const response = await request.post(oneClick, { form: { "List-Unsubscribe": "One-Click" } });
  expect(response.status()).toBe(200);

  await page.reload();
  await page.waitForLoadState("networkidle");
  for (const name of ["<b>Quinn</b> Quest", "rae@prospect.test"]) {
    await expect(row(page, name).locator(".pill").nth(1)).toHaveText("Unsubscribed");
    await expect(row(page, name).getByRole("link", { name: /Send a reminder/ })).toHaveCount(0);
  }
  const before = (await fakeServices(request)).sent.length;
  await page.getByRole("button", { name: "Invitation" }).click();
  await page.getByLabel("Chairs to invite").fill("quinn@prospect.test\nrae@prospect.test");
  await page.getByRole("button", { name: "Review and send" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Everyone you chose has unsubscribed, so there is nobody to send this to." })).toBeVisible();
  expect((await fakeServices(request)).sent.length).toBe(before);
});

test("a chair and an assistant get not found at Chair outreach, and a chair's domain does not answer outreach links", async ({ page, request }) => {
  for (const email of ["alice@e2e.test", "amy@e2e.test"]) {
    await signIn(page, email);
    await expectNotFound(page, OUTREACH);
    expect(await page.getByRole("navigation", { name: "Dashboard" }).getByRole("link", { name: "Chair outreach" }).count()).toBe(0);
  }
  const path = new URL(patFeedback).pathname;
  const viaWorker = (pathname: string) =>
    request.get(pathname, { headers: { "x-site-host": "alpha.localhost", "x-edge-secret": E2E_ENV.EDGE_SHARED_SECRET } });
  for (const pathname of [path, new URL(patJoin).pathname, new URL(quinnUnsubscribe).pathname, "/outreach"]) {
    expect((await viaWorker(pathname)).status(), pathname).toBe(404);
  }
  // On the app's own address the same link still answers.
  expect((await request.get(path)).status()).toBe(200);
  // A made-up or used link says so plainly.
  await page.goto("/outreach/feedback/made-up-link-0000000000000000");
  await expect(page.getByRole("heading", { name: "This link does not work" })).toBeVisible();
});

test("WCAG AA on the Add-ons page and on Chair outreach with its dialogs", async ({ page }) => {
  await signIn(page, "alice@e2e.test");
  await open(page, "/dashboard/alpha/add-ons");
  await expectAccessible(page);

  await signIn(page, "owner@e2e.test");
  await open(page, OUTREACH);
  await expectAccessible(page);
  await page.getByRole("button", { name: "Add a chair" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expectAccessible(page);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Edit The Authority Desk" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expectAccessible(page);
  await page.keyboard.press("Escape");
  await row(page, "Pat Prospect").getByRole("button", { name: "More for Pat Prospect" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expectAccessible(page);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Add-on introduction" }).click();
  await page.getByRole("button", { name: "Review and send" }).click();
  await expect(page.getByRole("dialog", { name: "Review and send" })).toBeVisible();
  await expectAccessible(page);
});

const ADDONS_PARTS: DesignPart[] = [
  { name: "page title", design: "main h1", built: ".page-title", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
  { name: "page kicker", design: "main header > div > div", built: ".page-kicker", props: ["fontSize", "fontWeight", "color"] },
  { name: "super admin label", design: "main header span", built: ".ao-admin-label", props: ["fontSize", "fontWeight", "letterSpacing", "textTransform", "color"] },
  { name: "edit button", design: "main header a.btn", built: ".page-head a.btn", props: ["minHeight", "borderTopColor", "borderTopLeftRadius", "fontSize", "fontWeight", "color", "paddingLeft"] },
  { name: "lead", design: "main > p", built: ".ao-lead", props: ["fontSize", "lineHeight", "color", "marginTop", "maxWidth"] },
  { name: "grid", design: "main > div[style*='grid']", built: ".ao-grid", props: ["marginTop", "columnGap", "rowGap"] },
  { name: "card", design: "main article", built: ".ao-card", props: ["backgroundColor", "borderTopColor", "borderTopLeftRadius", "boxShadow"] },
  { name: "picture", design: "main article img", built: ".ao-pic img", props: ["aspectRatio", "objectFit", "objectPosition"] },
  { name: "picture frame", design: "main article > div:first-child", built: ".ao-pic", props: ["borderBottomColor", "borderBottomWidth"] },
  { name: "card body", design: "main article > div:nth-child(2)", built: ".ao-body", props: ["paddingTop", "paddingLeft", "paddingBottom"] },
  { name: "logo box", design: "main article > div:nth-child(2) > div:first-child > div:first-child", built: ".ao-logo", props: ["width", "height", "borderTopLeftRadius", "borderTopColor"] },
  { name: "logo placeholder", design: "main article > div:nth-child(2) > div:first-child > div:first-child > div", built: ".ao-logo .ao-slot", props: ["backgroundColor", "color", "fontSize", "fontWeight"] },
  { name: "name", design: "main article h2", built: ".ao-name", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
  { name: "description", design: "main article p", built: ".ao-desc", props: ["fontSize", "lineHeight", "color", "marginTop"] },
  { name: "visit button", design: "main article a.btn", built: ".ao-card a.btn-primary", props: ["backgroundColor", "color", "minHeight", "fontSize", "fontWeight", "borderTopLeftRadius", "paddingLeft"] },
  { name: "ask button", design: "main article button.btn", built: ".ao-card button.btn", props: ["backgroundColor", "borderTopColor", "color", "minHeight", "fontSize", "fontWeight"] },
  { name: "buttons row", design: "main article > div:nth-child(2) > div:last-child", built: ".ao-actions", props: ["paddingTop", "columnGap"] },
  { name: "picture placeholder", design: "main article:nth-child(4) > div:first-child > div", built: ".ao-card:nth-child(4) .ao-pic .ao-slot", props: ["backgroundColor", "color", "fontSize", "fontWeight", "aspectRatio"] },
];

const OUTREACH_PARTS: DesignPart[] = [
  { name: "page title", design: "main h1", built: ".page-title", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
  { name: "invite button", design: "main header .btn", built: ".page-head .co-invite", props: ["backgroundColor", "color", "minHeight", "fontSize", "fontWeight", "paddingLeft"] },
  { name: "lead", design: "main > p", built: ".co-lead", props: ["fontSize", "lineHeight", "color", "marginTop", "maxWidth"] },
  { name: "stage card", design: "section[aria-labelledby='st-h'] > div > div", built: ".co-stage", props: ["paddingTop", "paddingLeft", "borderTopLeftRadius", "borderTopColor", "boxShadow", "backgroundColor"] },
  { name: "stage number", design: "section[aria-labelledby='st-h'] span", built: ".co-stage-number", props: ["width", "height", "backgroundColor", "color", "fontSize", "fontWeight"] },
  { name: "stage name", design: "section[aria-labelledby='st-h'] h3", built: ".co-stage-name", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
  { name: "stage count", design: "section[aria-labelledby='st-h'] > div > div > div:nth-child(2)", built: ".co-stage-count", props: ["fontSize", "fontWeight", "letterSpacing", "lineHeight", "marginTop"] },
  { name: "stage note", design: "section[aria-labelledby='st-h'] p", built: ".co-stage-note", props: ["fontSize", "lineHeight", "color"] },
  { name: "chairs card", design: "section[aria-labelledby='ch-h']", built: "section.co-chairs", props: ["paddingTop", "paddingLeft", "borderTopLeftRadius", "marginTop"] },
  { name: "table heading", design: "section[aria-labelledby='ch-h'] thead th", built: ".co-chairs thead th", props: ["backgroundColor", "fontSize", "fontWeight", "letterSpacing", "textTransform", "color"] },
  { name: "chair name", design: "section[aria-labelledby='ch-h'] tbody th div div:first-child", built: ".co-chairs tbody .row-title", props: ["fontSize", "fontWeight", "color"] },
  { name: "chair details", design: "section[aria-labelledby='ch-h'] tbody th div div:last-child", built: ".co-chairs tbody .co-sub", props: ["fontSize", "color"] },
  { name: "Invited pill", design: "section[aria-labelledby='ch-h'] tbody tr:nth-child(5) td:nth-child(2) span", built: ".co-chairs tbody .pill-warn", props: ["backgroundColor", "color", "fontSize", "fontWeight", "paddingLeft", "borderTopLeftRadius"] },
  { name: "Joined pill", design: "section[aria-labelledby='ch-h'] tbody tr:nth-child(3) td:nth-child(2) span", built: ".co-chairs tbody .co-pill-blue", props: ["backgroundColor", "color", "fontSize", "fontWeight", "paddingLeft"] },
  { name: "last message", design: "section[aria-labelledby='ch-h'] tbody td:nth-child(3) div", built: ".co-chairs tbody td:nth-child(3) .cell-text", props: ["fontSize", "lineHeight", "color"] },
  { name: "next step", design: "section[aria-labelledby='ch-h'] tbody a.btn", built: ".co-chairs tbody .co-step", props: ["minHeight", "paddingLeft", "fontSize", "fontWeight", "borderTopColor", "color"] },
  { name: "more button", design: "section[aria-labelledby='ch-h'] tbody .iconbtn", built: ".co-chairs tbody .iconbtn", props: ["width", "height", "color"] },
  { name: "message card", design: "#message", built: "#message", props: ["paddingTop", "paddingLeft", "borderTopLeftRadius"] },
  { name: "kind chosen", design: "#message [aria-pressed='true']", built: ".co-kind[aria-pressed='true']", props: ["backgroundColor", "color", "borderTopColor", "minHeight", "fontSize", "fontWeight", "paddingLeft", "borderTopLeftRadius"] },
  { name: "kind not chosen", design: "#message [aria-pressed='false']", built: ".co-kind[aria-pressed='false']", props: ["backgroundColor", "color", "borderTopColor"] },
  { name: "message box", design: "#message > div:nth-child(4) > div:nth-child(2)", built: ".co-msg", props: ["backgroundColor", "borderTopColor", "borderTopLeftRadius", "marginTop"] },
  { name: "message head", design: "#message > div:nth-child(4) > div:nth-child(2) > div:first-child", built: ".co-msg-head", props: ["backgroundColor", "paddingTop", "paddingLeft", "borderBottomColor"] },
  { name: "subject label", design: "#message > div:nth-child(4) > div:nth-child(2) > div:first-child > div:first-child", built: ".co-msg-label", props: ["fontSize", "fontWeight", "letterSpacing", "textTransform", "color"] },
  { name: "message body", design: "#message > div:nth-child(4) > div:nth-child(2) > div:nth-child(2)", built: ".co-msg-body", props: ["paddingTop", "paddingLeft", "paddingBottom"] },
  { name: "review button", design: "#message > div:nth-child(7) > .btn:first-child", built: "#message .btn-primary", props: ["backgroundColor", "color", "minHeight", "fontSize", "fontWeight"] },
  { name: "question", design: "#fq1", built: "#fq1", props: ["minHeight", "fontSize", "color", "borderTopColor", "borderTopLeftRadius"] },
  { name: "remove question", design: "section[aria-labelledby='fb-h'] .iconbtn", built: "section[aria-labelledby='fb-h'] .iconbtn", props: ["width", "height", "color"] },
  { name: "add-on name", design: "#brands .sw + div > div:first-child", built: ".co-brand-name", props: ["fontSize", "fontWeight", "color"] },
  { name: "add-on description", design: "#brands .sw + div > div:nth-child(2)", built: ".co-brand-desc", props: ["fontSize", "lineHeight", "color", "marginTop"] },
  { name: "add-on switch", design: "#brands .sw", built: ".co-brand .sw", props: ["width", "height"] },
  { name: "who sees", design: "#brands select", built: ".co-who", props: ["minHeight", "fontSize", "paddingLeft", "borderTopColor"] },
  { name: "preview", design: "#brands div[style*='dashed']", built: ".co-preview", props: ["borderTopStyle", "borderTopColor", "backgroundColor", "paddingTop", "borderTopLeftRadius"] },
  { name: "preview kicker", design: "#brands div[style*='dashed'] > div:first-child", built: ".co-preview-kicker", props: ["fontSize", "fontWeight", "letterSpacing", "textTransform", "color"] },
  { name: "preview title", design: "#brands div[style*='dashed'] > div:nth-child(2)", built: ".co-preview-title", props: ["fontSize", "fontWeight", "color", "marginTop"] },
  { name: "preview tile", design: "#brands div[style*='dashed'] > div:nth-child(3) > div:first-child", built: ".co-tile", props: ["paddingTop", "paddingLeft", "borderTopLeftRadius", "borderTopColor", "backgroundColor"] },
  { name: "tile bar", design: "#brands div[style*='dashed'] > div:nth-child(3) > div:first-child > div:first-child", built: ".co-tile-bar", props: ["width", "height", "backgroundColor"] },
  { name: "tile visit", design: "#brands div[style*='dashed'] > div:nth-child(3) > div:first-child > div:last-child", built: ".co-tile-visit", props: ["fontSize", "fontWeight", "color", "marginTop"] },
  { name: "proposed card", design: "#brands h3", built: ".co-proposed h3", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
  { name: "proposed pill", design: "#brands h3 + span", built: ".co-proposed-head .pill", props: ["backgroundColor", "color", "fontSize", "fontWeight"] },
];

test("the screens match their drawings", async ({ page, browser }) => {
  await signIn(page, "owner@e2e.test");
  await open(page, "/dashboard/alpha/add-ons");
  await expectToMatchDesign(page, browser, "AddOns.dc.html", ADDONS_PARTS);
  await open(page, OUTREACH);
  await expectToMatchDesign(page, browser, "ChairOutreach.dc.html", OUTREACH_PARTS);
});
