import path from "node:path";
import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { E2E_ENV, E2E_PORT } from "../../playwright.config";
import { acceptDialogs, answered, e2eDb, expectAccessible, expectNotFound, expectToMatchDesign, fakeServices, open, sidebarLinks, signIn, type DesignPart } from "./helpers";

/**
 * Speakers, end to end: the Speakers screen in the dashboard, the public
 * speaker page and the site's Speakers page, "Meet the speaker" on a
 * meeting page, and what a speaker sees with their link and code.
 *
 * It all happens on "india": chair ivy, co-chair ian, assistant iris, a
 * Modern front page, and three published meeting pages (two coming up,
 * one past). Runs in order; each test builds on the one before.
 */
test.describe.configure({ mode: "serial" });

const SCREEN = "/dashboard/india/speakers";
const at = (slug: string, pathname = "/") => `http://${slug}.localhost:${E2E_PORT}${pathname}`;
const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(400, 0x20)]);
const PHOTO = path.resolve("design/assets", "7415b814eed392b07bcd930c7a993206.jpg");

/** A request to the site's own address, as the Cloudflare Worker passes it on. */
const siteGet = (request: APIRequestContext, pathname: string, options: { maxRedirects?: number } = {}) =>
  request.get(pathname, { headers: { "x-site-host": "india.localhost", "x-edge-secret": E2E_ENV.EDGE_SHARED_SECRET }, ...options });

/** A visitor: a fresh browser with nobody signed in, at their own address. */
async function visitor(browser: Browser, options: { address?: string; width?: number } = {}) {
  const context = await browser.newContext({
    viewport: { width: options.width ?? 1440, height: 900 },
    extraHTTPHeaders: options.address ? { "x-forwarded-for": options.address } : undefined,
  });
  return context.newPage();
}

async function switchFeature(browser: Browser, name: string, on: boolean) {
  const admin = await browser.newContext();
  const owner = await admin.newPage();
  await signIn(owner, "owner@e2e.test");
  await open(owner, "/admin/sites");
  const feature = owner.getByRole("switch", { name: `${name} for india.localhost` });
  if ((await feature.getAttribute("aria-checked")) !== String(on)) await answered(owner, () => feature.click());
  await expect(feature).toHaveAttribute("aria-checked", String(on));
  await expect(feature).not.toHaveAttribute("data-busy", "true");
  await admin.close();
}

/** Opens a speaker on the Speakers screen as the chair. */
async function editSpeaker(page: Page, name: string) {
  await open(page, SCREEN);
  await page.getByRole("link", { name: `Edit ${name}` }).click();
  await expect(page.getByRole("heading", { name: `Editing: ${name}` })).toBeVisible();
  await page.waitForLoadState("networkidle");
}

async function setSwitch(page: Page, name: string, on: boolean) {
  const control = page.getByRole("switch", { name, exact: true });
  if ((await control.getAttribute("aria-checked")) !== String(on)) await control.click();
  await expect(control).toHaveAttribute("aria-checked", String(on));
}

/** Clicks, and waits for the server to answer the action it sends. */
async function act(page: Page, click: () => Promise<void>) {
  const answered = page.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname.startsWith("/dashboard/"));
  await click();
  await answered;
}

async function saveDraft(page: Page) {
  await act(page, () => page.getByRole("button", { name: "Save draft" }).click());
  await expect(page.getByRole("status").filter({ hasText: "Draft saved. Visitors see your changes once you publish." })).toBeVisible();
  await expect(page.locator(".ss-editor")).toHaveAttribute("data-dirty", "false");
}

async function publish(page: Page) {
  await act(page, () => page.getByRole("button", { name: "Publish", exact: true }).click());
  await expect(page.getByRole("status").filter({ hasText: "Published. This is now what visitors see." })).toBeVisible();
  await expect(page.locator(".ss-editor")).toHaveAttribute("data-status", "published");
  await page.waitForLoadState("networkidle");
}

async function addTalk(page: Page, talk: { title: string; summary: string; about: string; takeaways: string[]; bestFor: string }) {
  await page.getByRole("button", { name: "Add a talk" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a talk" });
  await dialog.getByLabel("Talk title").fill(talk.title);
  await dialog.getByLabel("In one or two sentences").fill(talk.summary);
  await dialog.getByLabel("What this talk covers").fill(talk.about);
  for (const [index, takeaway] of talk.takeaways.entries()) await dialog.getByLabel(`Takeaway ${index + 1}`).fill(takeaway);
  await dialog.getByLabel("Best for").fill(talk.bestFor);
  await dialog.getByRole("button", { name: "Add the talk" }).click();
  await expect(dialog).toBeHidden();
}

async function addSpeaker(page: Page, name: string) {
  await open(page, SCREEN);
  await page.getByRole("button", { name: "Add a speaker" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a speaker" });
  await dialog.getByLabel("Speaker name").fill(name);
  await dialog.getByRole("button", { name: "Add a speaker" }).click();
  await expect(page.getByRole("heading", { name: `Editing: ${name}` })).toBeVisible();
  await page.waitForLoadState("networkidle");
}

async function attach(page: Page, meetingDate: string | RegExp, talk: string) {
  await page.getByRole("button", { name: "Attach to a meeting or event" }).click();
  const dialog = page.getByRole("dialog", { name: "Attach to a meeting or event" });
  const meeting = dialog.getByLabel("Meeting");
  const options = await meeting.locator("option").allTextContents();
  const label = options.find((option) => (typeof meetingDate === "string" ? option.includes(meetingDate) : meetingDate.test(option)));
  expect(label, `a meeting matching ${meetingDate} in ${options.join(" | ")}`).toBeTruthy();
  await meeting.selectOption({ label: label! });
  await dialog.getByLabel("Talk").selectOption({ label: talk });
  await dialog.getByRole("button", { name: "Attach" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Attached." })).toBeVisible();
  await page.waitForLoadState("networkidle");
}

/**
 * "Mar 12, 2026": the date of one of india's meeting pages, as the Attach
 * list prints it. Read from the page itself, not worked out again from
 * today: the set-up made the page "21 days from now" when the run began,
 * and a run that passes midnight would otherwise look for the next day.
 */
async function shortDay(slug: "ce-coming" | "ce-past"): Promise<string> {
  const { rows } = await e2eDb().query(
    `select m.published->>'date' as date from meeting_pages m join sites s on s.id = m.site_id where s.slug = 'india' and m.slug = $1`,
    [slug],
  );
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(new Date(`${rows[0].date}T00:00:00Z`));
}

/* ------------------------------------------------------------------ who may open it */

test("Speakers is for the chairs, and for an assistant only once the chair gives them the screen", async ({ page, browser }) => {
  for (const email of ["ian@e2e.test", "iris@e2e.test", "ivy@e2e.test"]) await signIn(page, email);
  expect(await sidebarLinks(page)).toContain("Speakers");
  await open(page, SCREEN);
  await expect(page.getByRole("heading", { level: 1, name: "Speakers" })).toBeVisible();
  await expect(page.getByText("No speakers yet. Choose Add a speaker to make the first page.")).toBeVisible();

  const assistant = await (await browser.newContext()).newPage();
  await signIn(assistant, "iris@e2e.test");
  expect(await sidebarLinks(assistant)).not.toContain("Speakers");
  await expectNotFound(assistant, SCREEN);

  await open(page, "/dashboard/india/team");
  const grant = page.getByRole("switch", { name: /^Speakers for / });
  await expect(grant).not.toBeChecked();
  await grant.click();
  await expect(grant).toBeChecked();
  await expect(grant).not.toHaveAttribute("data-busy", "true");
  await signIn(assistant, "iris@e2e.test");
  expect(await sidebarLinks(assistant)).toContain("Speakers");
  await open(assistant, SCREEN);
  await expect(assistant.getByRole("heading", { level: 1, name: "Speakers" })).toBeVisible();
  await assistant.context().close();

  // Another site's chair, nobody signed in, and the site's own address.
  await signIn(page, "bob@e2e.test");
  await expectNotFound(page, SCREEN);
  await page.context().clearCookies();
  await page.goto(SCREEN);
  await expect(page).toHaveURL(/\/sign-in/);
  const guest = await visitor(browser);
  expect((await guest.goto(at("india", SCREEN)))?.status()).toBe(404);
  await guest.context().close();
});

/* ------------------------------------------------------------------ making a page */

test("a chair adds a speaker with two talks, a photo and resources, attaches them to a meeting and publishes", async ({ page }) => {
  acceptDialogs(page);
  await signIn(page, "ivy@e2e.test");
  await addSpeaker(page, "Sam Rivera");
  await expect(page.getByTestId("speaker-state")).toContainText("Visitors cannot see this page until you publish it.");

  await page.getByLabel("Title and company").fill("Founder, Rivera Growth Partners");
  await page.locator('input[aria-label="Choose a photo"]').setInputFiles(PHOTO);
  await expect(page.getByText("Photo added. Save to keep it on the page.")).toBeVisible();
  await page.getByLabel("About the speaker").fill("Sam built and sold two companies.\n\nSam now advises founders on growth.");
  await page.getByLabel("Website").fill("https://rivera.example.com");
  await page.getByLabel("LinkedIn").fill("https://www.linkedin.com/in/sam-rivera-example");
  await page.getByLabel("Book or other link").fill("books.example.com/scale-up");

  await addTalk(page, {
    title: "Scaling without chaos",
    summary: "What to do when growth outruns the team.",
    about: "Most companies stall when the founder is still in every decision.\n\nA working session with the group.",
    takeaways: ["Spot the bottleneck", "Delegate the right work"],
    bestFor: "Chief Executive groups",
  });
  await addTalk(page, { title: "Hiring your first leaders", summary: "Who to hire first, and how.", about: "", takeaways: [], bestFor: "Small business owners" });
  await expect(page.getByRole("button", { name: "Edit Hiring your first leaders" })).toBeVisible();

  await page.getByRole("button", { name: "Add a link" }).click();
  const link = page.getByRole("dialog", { name: "Add a link" });
  await link.getByLabel("Name").fill("Recommended reading");
  await link.getByLabel("Link").fill("https://reading.example.com/list");
  await link.getByRole("button", { name: "Add the link" }).click();
  await page.locator('input[aria-label="Choose a file"]').setInputFiles({ name: "Session slides.pdf", mimeType: "application/pdf", buffer: PDF });
  await expect(page.getByText("Session slides added. Save to keep it on the page.")).toBeVisible();
  const resources = page.locator('[aria-labelledby="rs-h"] tbody tr');
  await expect(resources).toHaveCount(2);
  await expect(resources.nth(1)).toContainText("Session slides");
  await expect(resources.nth(1)).toContainText("PDF");
  await expect(resources.nth(1)).toContainText("You");
  await saveDraft(page);

  // Not on the site before it is published.
  expect((await siteGet(page.request, "/speakers/sam-rivera")).status()).toBe(404);

  const coming = await shortDay("ce-coming");
  await attach(page, coming, "Scaling without chaos");
  const attached = page.locator('[aria-labelledby="at-h"] tbody tr');
  await expect(attached).toHaveCount(1);
  await expect(attached).toContainText("Chief Executive group meeting");
  await expect(page.locator('[aria-labelledby="tk-h"] tbody tr').first()).toContainText(`Chief Executive group meeting · ${coming}`);
  await expect(page.locator('[aria-labelledby="tk-h"] tbody tr').nth(1)).toContainText("Not used yet");

  await publish(page);
  await expect(page.getByTestId("speaker-state")).toContainText("india.localhost/speakers/sam-rivera");
  const row = page.locator('[aria-labelledby="ys-h"] tbody tr').first();
  await expect(row).toContainText("Sam Rivera");
  await expect(row).toContainText("2 talks");
  await expect(row).toContainText(`${coming} · Chief Executive group meeting`);
  await expect(row.locator(".pill")).toHaveText("Published");
});

test("the speaker page shows the talk at this meeting, and the meeting page meets the speaker", async ({ browser }) => {
  const guest = await visitor(browser);
  await guest.goto(at("india", "/speakers/sam-rivera"));
  await expect(guest.getByRole("heading", { level: 1, name: "Sam Rivera" })).toBeVisible();
  await expect(guest.locator(".spk-pill")).toHaveText("Guest speaker · Chief Executive group");
  await expect(guest.locator(".spk-talk-title")).toHaveText("Scaling without chaos");
  await expect(guest.locator('[data-fact="date"]')).toContainText("Date");
  await expect(guest.locator('[data-fact="time"]')).toContainText("8:00 AM to 12:00 PM");
  // The meeting location shows only when the chair switches it on.
  await expect(guest.locator('[data-fact="location"]')).toHaveCount(0);
  await expect(guest.getByRole("link", { name: "Book a CEO interview" }).first()).toHaveAttribute("href", "/interview?from=speaker-sam-rivera");
  await expect(guest.getByRole("link", { name: "See the meeting page" })).toHaveAttribute("href", "/meetings/ce-coming");
  await expect(guest.getByRole("heading", { name: "About this talk" })).toBeVisible();
  await expect(guest.locator(".spk-takeaways li")).toHaveText(["Spot the bottleneck", "Delegate the right work"]);
  await expect(guest.getByRole("link", { name: /books\.example\.com/ })).toHaveAttribute("href", "https://books.example.com/scale-up");
  await expect(guest.getByRole("heading", { name: "Talks Sam gives" })).toBeVisible();
  await expect(guest.locator(".spk-card").first().locator(".spk-here")).toHaveText("At this meeting");
  await expect(guest.locator(".spk-card").nth(1).locator(".spk-here")).toHaveCount(0);
  // Resources wait for the meeting, for everyone.
  await expect(guest.locator('[data-section="resources"]')).toHaveAttribute("data-state", "wait");
  await expect(guest.getByRole("heading", { name: "Available after the meeting" })).toBeVisible();
  await expect(guest.getByRole("heading", { name: "Join us as a guest for this talk" })).toBeVisible();
  await expect(guest.getByRole("heading", { name: "Before the meeting" })).toHaveCount(0);

  await guest.getByRole("link", { name: "See the meeting page" }).click();
  await expect(guest).toHaveURL(at("india", "/meetings/ce-coming"));
  const block = guest.locator('[data-section="speaker"]');
  await expect(block.getByRole("heading", { name: "Sam Rivera" })).toBeVisible();
  await expect(block).toContainText("Founder, Rivera Growth Partners");
  await expect(block).toContainText("Scaling without chaos. What to do when growth outruns the team.");
  await block.getByRole("link", { name: "Meet the speaker" }).click();
  await expect(guest).toHaveURL(at("india", "/speakers/sam-rivera"));

  // The other meetings have no speaker yet.
  await guest.goto(at("india", "/meetings/ce-later"));
  await expect(guest.locator('[data-section="speaker"]')).toHaveCount(0);
  await guest.context().close();
});

test("resources open for members with the private link, for everyone once the chair allows it", async ({ page, browser }) => {
  acceptDialogs(page);
  await signIn(page, "ivy@e2e.test");
  await editSpeaker(page, "Sam Rivera");
  await setSwitch(page, "Release only after the meeting", false);
  await publish(page);
  const shown = await page.locator("#r-link").inputValue();
  expect(shown).toMatch(/^india\.localhost\/speakers\/sam-rivera\?key=[A-Za-z0-9_-]{32,}$/);
  const memberLink = at("india", shown.slice("india.localhost".length));

  const guest = await visitor(browser);
  await guest.goto(at("india", "/speakers/sam-rivera"));
  await expect(guest.locator('[data-section="resources"]')).toHaveAttribute("data-state", "locked");
  await expect(guest.getByRole("heading", { name: "For members of the group" })).toBeVisible();
  await expect(guest.locator(".spk-res")).toHaveCount(0);

  await guest.goto(memberLink);
  await expect(guest.locator('[data-section="resources"]')).toHaveAttribute("data-state", "open");
  const slides = guest.getByRole("link", { name: /Session slides/ });
  const href = await slides.getAttribute("href");
  expect(href).toMatch(/^\/speakers\/sam-rivera\/resources\/[a-z0-9]+\?key=/);
  const file = await siteGet(guest.request, href!);
  expect(file.status()).toBe(200);
  expect(file.headers()["content-type"]).toBe("application/pdf");
  // The same address without the key, or with a wrong one, finds nothing.
  expect((await siteGet(guest.request, href!.split("?")[0])).status()).toBe(404);
  expect((await siteGet(guest.request, `${href!.split("?")[0]}?key=wrong`)).status()).toBe(404);
  const reading = await siteGet(guest.request, (await guest.getByRole("link", { name: /Recommended reading/ }).getAttribute("href"))!, { maxRedirects: 0 });
  expect(reading.status()).toBe(302);
  expect(reading.headers().location).toBe("https://reading.example.com/list");
  await expect(guest.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);

  // With "Group members only" off, every visitor gets them.
  await setSwitch(page, "Group members only", false);
  await expect(page.locator("#r-link")).toHaveCount(0);
  await publish(page);
  await guest.goto(at("india", "/speakers/sam-rivera"));
  await expect(guest.locator('[data-section="resources"]')).toHaveAttribute("data-state", "open");
  await expect(guest.locator(".spk-res")).toHaveCount(2);

  // Back as drawn: members only, after the meeting.
  await setSwitch(page, "Group members only", true);
  await setSwitch(page, "Release only after the meeting", true);
  await publish(page);
  await guest.goto(memberLink);
  await expect(guest.locator('[data-section="resources"]')).toHaveAttribute("data-state", "wait");
  await guest.context().close();
});

test("a guest's request from the speaker page lands on the board, put down to the speaker", async ({ page, browser, request }) => {
  const before = (await fakeServices(request)).sent.length;
  const guest = await visitor(browser, { address: "203.0.113.71" });
  await guest.goto(at("india", "/speakers/sam-rivera"));
  await guest.waitForLoadState("networkidle");
  const form = guest.locator("#next");
  await expect(form.getByRole("heading", { name: "Request a guest seat" })).toBeVisible();
  await expect(form).toContainText("Your request goes to Ivy Chair or Ian Cochair.");
  await form.getByRole("button", { name: "Request a guest seat" }).click();
  await expect(form.getByRole("alert")).toHaveText("Your request was not sent yet. Check the fields marked below.");
  await form.getByLabel("Full name").fill("Gail Guest");
  await form.getByLabel("Email").fill("gail@example.com");
  await form.getByLabel("Company").fill("Guest Works");
  await form.getByLabel("Title").fill("President");
  await form.getByLabel("Number of employees").selectOption("51 to 200");
  await form.getByLabel("Annual revenue").selectOption("$5M to $20M");
  await form.getByLabel("I agree to be contacted about this meeting.").check();
  await form.getByRole("button", { name: "Request a guest seat" }).click();
  await expect(form.getByRole("heading", { name: "Request received" })).toBeVisible();
  await expect(form).toContainText("Thank you. Ivy Chair or Ian Cochair will be in touch to set up a short conversation.");
  await guest.context().close();

  const sent = (await fakeServices(request)).sent.slice(before);
  expect(sent.map((mail) => mail.subject)).toContain("New guest request: Gail Guest");

  await signIn(page, "ivy@e2e.test");
  await open(page, "/dashboard/india/leads");
  const card = page.locator(".gl-card", { hasText: "Gail Guest" });
  await expect(card).toContainText("Speaker page · Sam Rivera");
});

/* ------------------------------------------------------------------ what a speaker sees */

test("a speaker's link locks after five wrong codes", async ({ page, browser }) => {
  acceptDialogs(page);
  await signIn(page, "ivy@e2e.test");
  await addSpeaker(page, "Dana Lee");
  await page.getByLabel("Title and company").fill("Chief Executive, Lee Logistics");
  await addTalk(page, { title: "Running a family business", summary: "Keeping the family and the business healthy.", about: "", takeaways: [], bestFor: "Owners" });
  await saveDraft(page);
  await attach(page, await shortDay("ce-past"), "Running a family business");
  await publish(page);
  await page.getByRole("switch", { name: "Let the speaker add to this page" }).click();
  await page.getByLabel("Access code").fill("dana-code-1");
  await page.getByRole("button", { name: "Set code" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Code saved." })).toBeVisible();

  const speaker = await visitor(browser, { address: "198.51.100.20" });
  await speaker.goto(at("india", "/speakers/dana-lee/edit"));
  await expect(speaker.getByRole("heading", { name: "Enter your access code" })).toBeVisible();
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    await speaker.getByLabel("Access code").fill(`wrong-${attempt}`);
    await speaker.getByRole("button", { name: "Continue" }).click();
    await expect(speaker.locator("#sk-code-error")).toContainText(`${5 - attempt} ${5 - attempt === 1 ? "try is" : "tries are"} left`);
  }
  await speaker.getByLabel("Access code").fill("wrong-5");
  await speaker.getByRole("button", { name: "Continue" }).click();
  await expect(speaker.locator("#sk-code-error")).toHaveText("Too many wrong codes. This link is locked for now. Try again in 15 minutes.");
  // The right code waits out the lock too.
  await speaker.getByLabel("Access code").fill("dana-code-1");
  await speaker.getByRole("button", { name: "Continue" }).click();
  await expect(speaker.locator("#sk-code-error")).toContainText("Too many wrong codes.");
  await speaker.context().close();

  await page.reload();
  await expect(page.getByTestId("code-state")).toContainText("The link is locked after too many wrong codes until");
});

test("a speaker opens their page with the right code, adds to it, and the chair approves it", async ({ page, browser, request }) => {
  acceptDialogs(page);
  await signIn(page, "ivy@e2e.test");
  await editSpeaker(page, "Sam Rivera");
  await expect(page.getByRole("heading", { name: "Speaker access" })).toBeVisible();
  await expect(page.getByText("Off. Only you and your team can edit this page.")).toBeVisible();
  await page.getByRole("switch", { name: "Let the speaker add to this page" }).click();
  await expect(page.getByText("On. The speaker can add details about their talks with a link and a code you set.")).toBeVisible();
  await expect(page.locator("#sa-link")).toHaveValue("india.localhost/speakers/sam-rivera/edit");

  const speaker = await visitor(browser, { address: "198.51.100.30" });
  // No code yet: the link is not open.
  await speaker.goto(at("india", "/speakers/sam-rivera/edit"));
  // By its words: once the page's scripts have loaded, the framework's own announcer is an alert too.
  await expect(speaker.getByRole("alert").filter({ hasText: "This link is not open right now" })).toHaveText(
    "This link is not open right now. Ask your chair to send it again.",
  );
  await expect(speaker.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);

  await page.getByLabel("Access code").fill("river-42");
  await page.getByRole("button", { name: "Set code" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Code saved." })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(page.locator('[aria-labelledby="ys-h"] tbody tr', { hasText: "Sam Rivera" }).locator(".pill")).toHaveText("Published");

  // The chair emails the speaker their link, in the chair's name. The code is never in it.
  const linkBefore = (await fakeServices(request)).sent.length;
  await page.getByLabel("Speaker's email address").fill("sam@rivera.example");
  await page.getByRole("button", { name: "Email the link" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Link emailed to sam@rivera.example." })).toBeVisible();
  await expect(page.getByTestId("link-emailed")).toContainText("Link emailed to sam@rivera.example on ");
  const [linkMail] = (await fakeServices(request)).sent.slice(linkBefore);
  expect(linkMail).toMatchObject({ to: "sam@rivera.example", from: "invitation@localhost", fromName: "Ivy Chair" });
  expect(linkMail.subject).toMatch(/^Your speaker page with /);
  expect(linkMail.text).toContain("india.localhost");
  expect(linkMail.text).toContain("/speakers/sam-rivera/edit");
  expect(linkMail.text).not.toContain("river-42");

  await speaker.reload();
  await expect(speaker.locator(".sa-for")).toHaveText("Speaker page for Sam Rivera");
  await expect(speaker.getByText("Ivy Chair sent you a code separately from this link.")).toBeVisible();
  await speaker.getByLabel("Access code").fill("river-41");
  await speaker.getByRole("button", { name: "Continue" }).click();
  await expect(speaker.locator("#sk-code-error")).toContainText("That code is not right.");
  await speaker.getByLabel("Access code").fill("river-42");
  await speaker.getByRole("button", { name: "Continue" }).click();
  await expect(speaker.getByRole("heading", { name: "Welcome, Sam" })).toBeVisible();
  await speaker.waitForLoadState("networkidle");
  await expect(speaker.getByLabel("Talk title").first()).toHaveValue("Scaling without chaos");

  // The cookie only opens this speaker's page.
  const other = await speaker.goto(at("india", "/speakers/dana-lee/edit"));
  expect(other?.status()).toBe(200);
  await expect(speaker.getByRole("heading", { name: "Enter your access code" })).toBeVisible();
  const cookies = await speaker.context().cookies();
  const visit = cookies.find((cookie) => cookie.name === "cag_speaker");
  expect(visit?.httpOnly).toBe(true);
  expect(visit?.path).toBe("/speakers/sam-rivera/edit");
  await speaker.goto(at("india", "/speakers/sam-rivera/edit"));
  await speaker.waitForLoadState("networkidle");

  await speaker.getByLabel("What this talk covers").first().fill("A hands-on session on growing without losing control.");
  await speaker.getByLabel("Takeaway 3 for talk 1").fill("Plan the next hire");
  await speaker.getByRole("button", { name: "Add a link" }).click();
  const dialog = speaker.getByRole("dialog", { name: "Add a link" });
  await dialog.getByLabel("Name").fill("Growth checklist");
  await dialog.getByLabel("Link").fill("https://checklist.example.com");
  await dialog.getByRole("button", { name: "Add the link" }).click();
  await speaker.getByLabel("Note to your chair").fill("Please use my new title: Managing Partner.");
  await speaker.getByRole("button", { name: "Save for later" }).click();
  await expect(speaker.getByRole("status").filter({ hasText: "Saved. Come back to it any time, then send it to Ivy." })).toBeVisible();

  // Saved for later is the speaker's own: nothing for the chair yet.
  await page.reload();
  await expect(page.getByRole("heading", { name: "From the speaker", exact: true })).toHaveCount(0);

  const before = (await fakeServices(request)).sent.length;
  await speaker.getByRole("button", { name: "Send to Ivy" }).click();
  await expect(speaker.getByRole("status").filter({ hasText: "Sent to Ivy. Nothing shows on the page until Ivy approves it." })).toBeVisible();
  const sent = (await fakeServices(request)).sent.slice(before);
  expect(sent.map((mail) => mail.to).sort()).toEqual(["ian@e2e.test", "ivy@e2e.test"]);
  expect(sent[0].subject).toBe("Sam Rivera sent details for their speaker page");

  // The speaker's preview shows it; visitors do not see it.
  await speaker.getByRole("link", { name: "Preview my page" }).click();
  await expect(speaker.getByText("Preview of your page, with what you added.")).toBeVisible();
  await expect(speaker.locator('[data-section="talk"]')).toContainText("A hands-on session on growing without losing control.");
  await speaker.context().close();
  const guest = await visitor(browser);
  await guest.goto(at("india", "/speakers/sam-rivera"));
  await expect(guest.locator('[data-section="talk"]')).not.toContainText("A hands-on session");

  await page.reload();
  const review = page.locator('[aria-labelledby="fs-h"]');
  await expect(review.getByRole("heading", { name: "From the speaker", exact: true })).toBeVisible();
  await expect(review).toContainText("Scaling without chaos (changed)");
  await expect(review).toContainText("Growth checklist (Link)");
  await expect(review).toContainText("Please use my new title: Managing Partner.");
  const approvedBefore = (await fakeServices(request)).sent.length;
  await review.getByRole("button", { name: "Approve all" }).click();
  await expect(page.getByRole("heading", { name: "From the speaker", exact: true })).toHaveCount(0);
  // The speaker hears that what they sent was approved, at the address the chair used.
  expect((await fakeServices(request)).sent.slice(approvedBefore).map((mail) => [mail.to, mail.subject])).toEqual([["sam@rivera.example", "Your speaker page details are approved"]]);
  await expect(page.locator('[aria-labelledby="rs-h"] tbody tr', { hasText: "Growth checklist" })).toContainText("Speaker");
  // Approved into the draft: visitors see it once the chair publishes.
  await guest.reload();
  await expect(guest.locator('[data-section="talk"]')).not.toContainText("A hands-on session");
  await publish(page);
  await guest.reload();
  await expect(guest.locator('[data-section="talk"]')).toContainText("A hands-on session on growing without losing control.");
  await expect(guest.locator(".spk-takeaways li")).toHaveText(["Spot the bottleneck", "Delegate the right work", "Plan the next hire"]);
  await guest.context().close();
});

/* ------------------------------------------------------------------ after the meeting, and the list */

test("after the meeting the page is a record and books a CEO interview", async ({ page, browser }) => {
  const guest = await visitor(browser, { address: "203.0.113.72" });
  await guest.route("https://calendly.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<h1>Pick a time</h1>" }));
  await guest.goto(at("india", "/speakers/dana-lee"));
  await guest.waitForLoadState("networkidle");
  await expect(guest.locator(".spk-pill")).toHaveText("Past speaker · Chief Executive group");
  await expect(guest.locator('[data-fact="date"]')).toContainText("Spoke on");
  await expect(guest.locator('[data-fact="time"]')).toHaveCount(0);
  await expect(guest.getByRole("heading", { name: "Join us at the next meeting" })).toBeVisible();
  await expect(guest.locator(".spk-next-lead")).toContainText("The group's next meeting is on");
  const form = guest.locator("#next");
  await expect(form.getByRole("heading", { name: "Book a CEO interview" })).toBeVisible();
  await form.getByLabel("Full name").fill("Lou Lead");
  await form.getByLabel("Email").fill("lou@example.com");
  await form.getByLabel("Company").fill("Lead Co");
  await form.getByLabel("Title").fill("CEO");
  await form.getByLabel("Number of employees").selectOption("11 to 50");
  await form.getByLabel("Annual revenue").selectOption("$1M to $4M");
  await form.getByLabel("I agree to be contacted about this meeting.").check();
  await form.getByRole("button", { name: "Book a CEO interview" }).click();
  await expect(guest.getByRole("heading", { name: "Pick a time" })).toBeVisible();
  const landed = new URL(guest.url());
  expect(`${landed.origin}${landed.pathname}`).toBe("https://calendly.com/ivy-chair/15-minute-call");
  expect(landed.searchParams.get("email")).toBe("lou@example.com");
  await guest.context().close();

  await signIn(page, "ivy@e2e.test");
  await open(page, "/dashboard/india/leads");
  await expect(page.locator(".gl-card", { hasText: "Lou Lead" })).toContainText("Speaker page · Dana Lee");
});

test("the Speakers page lists who is coming and who has been, and the chair can hide the past", async ({ page, browser }) => {
  const guest = await visitor(browser);
  await guest.goto(at("india", "/speakers"));
  await expect(guest.getByRole("heading", { level: 1, name: "Speakers" })).toBeVisible();
  const coming = guest.locator('[data-section="coming"]');
  await expect(coming.locator(".spk-person h3")).toHaveText(["Sam Rivera"]);
  await expect(coming.locator(".spk-person-pill")).toHaveText(["Upcoming"]);

  // Past speakers start hidden behind the subtle button at the bottom of Coming up.
  const pastToggle = coming.getByRole("button", { name: "Check out our past speakers" });
  await expect(pastToggle).toBeVisible();
  await expect(pastToggle).toHaveAttribute("aria-expanded", "false");
  await expect(guest.locator('[data-section="past"]')).toHaveCount(0);
  await expect(guest.getByRole("heading", { name: "Past speakers" })).toHaveCount(0);

  // Clicking reveals past speakers inline, and clicking again collapses them.
  await pastToggle.click();
  const hideToggle = coming.getByRole("button", { name: "Hide past speakers" });
  await expect(hideToggle).toHaveAttribute("aria-expanded", "true");
  const past = guest.locator('[data-section="past"]');
  await expect(past.getByRole("heading", { name: "Past speakers" })).toBeVisible();
  await expect(past.locator(".spk-person h3")).toHaveText(["Dana Lee"]);
  await expect(past.locator(".spk-person-date")).toHaveText(/^[A-Z][a-z]+ \d{4}$/);
  await hideToggle.click();
  await expect(coming.getByRole("button", { name: "Check out our past speakers" })).toHaveAttribute("aria-expanded", "false");
  await expect(guest.locator('[data-section="past"]')).toHaveCount(0);
  await expect(guest.getByRole("link", { name: "Book a CEO interview" }).last()).toHaveAttribute("href", "/interview?from=speakers");

  await signIn(page, "ivy@e2e.test");
  await open(page, SCREEN);
  await page.getByRole("switch", { name: "Show past speakers" }).click();
  await expect(page.getByRole("switch", { name: "Show past speakers" })).not.toBeChecked();
  await expect(page.getByRole("switch", { name: "Show past speakers" })).not.toHaveAttribute("data-busy", "true");
  await guest.reload();
  await expect(guest.getByRole("button", { name: "Check out our past speakers" })).toHaveCount(0);
  await expect(guest.getByRole("heading", { name: "Past speakers" })).toHaveCount(0);
  await expect(guest.locator(".spk-person")).toHaveCount(1);
  await page.getByRole("switch", { name: "Show past speakers" }).click();
  await expect(page.getByRole("switch", { name: "Show past speakers" })).toBeChecked();
  await expect(page.getByRole("switch", { name: "Show past speakers" })).not.toHaveAttribute("data-busy", "true");
  await guest.reload();
  await expect(guest.getByRole("heading", { name: "Past speakers" })).toHaveCount(0);
  await coming.getByRole("button", { name: "Check out our past speakers" }).click();
  await expect(guest.getByRole("heading", { name: "Past speakers" })).toBeVisible();

  await guest.getByRole("link", { name: /Sam Rivera/ }).click();
  await expect(guest).toHaveURL(at("india", "/speakers/sam-rivera"));
  await guest.context().close();
});

test("Before the meeting shows only while Speaker pre-work is on", async ({ page, browser }) => {
  await signIn(page, "ivy@e2e.test");
  await editSpeaker(page, "Sam Rivera");
  await expect(page.getByRole("heading", { name: "Before the meeting" })).toHaveCount(0);

  await switchFeature(browser, "Speaker pre-work", true);
  await editSpeaker(page, "Sam Rivera");
  await page.getByRole("button", { name: "Add an item" }).click();
  await page.getByLabel("Item 1", { exact: true }).fill("Write down the one decision you keep putting off.");
  await page.getByRole("button", { name: "Add an item" }).click();
  await page.getByLabel("Item 2", { exact: true }).fill("Bring your current organization chart.");
  await publish(page);

  const guest = await visitor(browser);
  await guest.goto(at("india", "/speakers/sam-rivera"));
  const prework = guest.locator('[data-section="prework"]');
  await expect(prework.getByRole("heading", { name: "Before the meeting" })).toBeVisible();
  await expect(prework).toContainText("For members of the group. Sam asks that you come having done the following.");
  await expect(prework.locator("li")).toHaveText(["1. Write down the one decision you keep putting off.", "2. Bring your current organization chart."]);

  await switchFeature(browser, "Speaker pre-work", false);
  await guest.reload();
  await expect(guest.locator('[data-section="prework"]')).toHaveCount(0);
  await editSpeaker(page, "Sam Rivera");
  await expect(page.getByRole("heading", { name: "Before the meeting" })).toHaveCount(0);
  await guest.context().close();
});

test("with Speaker pages switched off there is no link, no screen and no page, and another site has none of it", async ({ page, browser }) => {
  await switchFeature(browser, "Speaker pages", false);
  await signIn(page, "ivy@e2e.test");
  expect(await sidebarLinks(page)).not.toContain("Speakers");
  await expectNotFound(page, SCREEN);
  const guest = await visitor(browser);
  for (const pathname of ["/speakers", "/speakers/sam-rivera", "/speakers/sam-rivera/edit"]) {
    expect((await guest.goto(at("india", pathname)))?.status(), pathname).toBe(404);
  }
  await guest.goto(at("india", "/meetings/ce-coming"));
  await expect(guest.locator('[data-section="speaker"]')).toHaveCount(0);
  await switchFeature(browser, "Speaker pages", true);

  for (const pathname of ["/speakers/sam-rivera", "/speakers/sam-rivera/edit", "/speakers/dana-lee"]) {
    expect((await guest.goto(at("alpha", pathname)))?.status(), pathname).toBe(404);
  }
  await guest.goto(at("india", "/speakers/sam-rivera"));
  await expect(guest.getByRole("heading", { level: 1, name: "Sam Rivera" })).toBeVisible();
  await guest.context().close();
});

/* ------------------------------------------------------------------ WCAG AA and the drawings */

test.describe("accessibility: WCAG AA", () => {
  test("the Speakers screen, with its dialogs", async ({ page }) => {
    await signIn(page, "ivy@e2e.test");
    await editSpeaker(page, "Sam Rivera");
    await expectAccessible(page);
    await page.getByRole("button", { name: "Edit Scaling without chaos" }).click();
    await expect(page.getByRole("dialog", { name: "Edit the talk" })).toBeVisible();
    await expectAccessible(page);
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", { name: "Attach to a meeting or event" }).click();
    await expect(page.getByRole("dialog", { name: "Attach to a meeting or event" })).toBeVisible();
    await expectAccessible(page);
  });

  test("the speaker page, before and after the meeting, and the Speakers page", async ({ browser }) => {
    const guest = await visitor(browser);
    for (const pathname of ["/speakers/sam-rivera", "/speakers/dana-lee", "/speakers"]) {
      await guest.goto(at("india", pathname));
      await expectAccessible(guest);
    }
    await guest.getByRole("button", { name: "Check out our past speakers" }).click();
    await expect(guest.getByRole("heading", { name: "Past speakers" })).toBeVisible();
    await expectAccessible(guest);
    await guest.context().close();
  });

  test("what a speaker sees: the code, and their own page", async ({ browser }) => {
    const speaker = await visitor(browser, { address: "198.51.100.40" });
    await speaker.goto(at("india", "/speakers/sam-rivera/edit"));
    await expectAccessible(speaker);
    await speaker.getByLabel("Access code").fill("river-42");
    await speaker.getByRole("button", { name: "Continue" }).click();
    await expect(speaker.getByRole("heading", { name: "Welcome, Sam" })).toBeVisible();
    await expectAccessible(speaker);
    await speaker.context().close();
  });
});

const SETUP_PARTS: DesignPart[] = [
  { name: "main area", design: "main", built: ".dash-main", props: ["paddingTop", "paddingLeft", "paddingRight"] },
  { name: "page title", design: "main h1", built: ".page-title", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
  { name: "add a speaker", design: "main header .btn", built: ".page-head .btn-primary", props: ["backgroundColor", "color", "minHeight", "borderTopLeftRadius", "fontSize", "fontWeight", "paddingLeft"] },
  { name: "lead", design: "main > p", built: ".ss-lead", props: ["fontSize", "lineHeight", "color", "marginTop", "maxWidth"] },
  { name: "card", design: '[aria-labelledby="ys-h"]', built: '[aria-labelledby="ys-h"]', props: ["backgroundColor", "borderTopLeftRadius", "borderTopColor", "paddingTop", "paddingLeft", "boxShadow", "marginTop"] },
  { name: "card heading", design: "#ys-h", built: "#ys-h", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
  { name: "table heading", design: '[aria-labelledby="ys-h"] thead th', built: '[aria-labelledby="ys-h"] thead th', props: ["backgroundColor", "fontSize", "fontWeight", "letterSpacing", "textTransform", "color", "paddingTop", "paddingLeft"] },
  { name: "speaker name", design: '[aria-labelledby="ys-h"] tbody th div div:first-child', built: '[aria-labelledby="ys-h"] tbody .row-title', props: ["fontSize", "fontWeight", "color"] },
  { name: "speaker role", design: '[aria-labelledby="ys-h"] tbody th div div:last-child', built: '[aria-labelledby="ys-h"] tbody th .ss-cell', props: ["fontSize", "color"] },
  { name: "talks count", design: '[aria-labelledby="ys-h"] tbody td:nth-child(2) div', built: '[aria-labelledby="ys-h"] tbody td:nth-child(2) div', props: ["fontSize", "color"] },
  { name: "next date", design: '[aria-labelledby="ys-h"] tbody td:nth-child(3) div', built: '[aria-labelledby="ys-h"] tbody td:nth-child(3) div', props: ["fontSize", "lineHeight", "color"] },
  { name: "Published pill", design: '[aria-labelledby="ys-h"] tbody tr:nth-child(1) td:nth-child(4) span', built: '[aria-labelledby="ys-h"] .pill-ok', props: ["backgroundColor", "color", "fontSize", "fontWeight", "paddingLeft", "borderTopLeftRadius"] },
  { name: "Waiting for speaker pill", design: '[aria-labelledby="ys-h"] tbody tr:nth-child(3) td:nth-child(4) span', built: '[aria-labelledby="ys-h"] .ss-pill-wait', props: ["backgroundColor", "color", "fontSize", "fontWeight"] },
  { name: "row icon button", design: '[aria-labelledby="ys-h"] .iconbtn', built: '[aria-labelledby="ys-h"] .iconbtn', props: ["color", "width", "height"] },
  { name: "editing title", design: "main > div > h2", built: ".ss-edit-title", props: ["fontSize", "fontWeight", "lineHeight", "color"] },
  { name: "details heading", design: "#sd-h", built: "#sd-h", props: ["fontSize", "fontWeight", "color"] },
  { name: "details help", design: '[aria-labelledby="sd-h"] .help', built: '[aria-labelledby="sd-h"] .help', props: ["fontSize", "lineHeight", "color"] },
  { name: "label", design: 'label[for="sp-name"]', built: 'label[for="sp-name"]', props: ["fontSize", "fontWeight", "color", "marginBottom"] },
  { name: "name field", design: "#sp-name", built: "#sp-name", props: ["minHeight", "borderTopColor", "borderTopLeftRadius", "fontSize", "color", "paddingLeft", "width"] },
  { name: "about field", design: "#sp-bio", built: "#sp-bio", props: ["height", "width"] },
  { name: "website field", design: "#sp-web", built: "#sp-web", props: ["width"] },
  { name: "photo circle", design: '[aria-labelledby="sd-h"] div:has(> [data-picture-slot])', built: ".ss-photo", props: ["width", "height", "borderTopWidth", "borderTopColor", "borderTopLeftRadius"] },
  { name: "talks table heading", design: '[aria-labelledby="tk-h"] thead th', built: '[aria-labelledby="tk-h"] thead th', props: ["fontSize", "paddingLeft"] },
  { name: "who can open them", design: '[aria-labelledby="rs-h"] h3', built: ".ss-h3", props: ["fontSize", "fontWeight", "color", "marginTop", "marginBottom"] },
  { name: "private link field", design: "#r-link", built: "#r-link", props: ["minHeight", "fontSize", "color", "width"] },
  { name: "attached table select", design: '[aria-labelledby="at-h"] select', built: '[aria-labelledby="at-h"] select', props: ["minHeight", "fontSize", "paddingLeft"] },
  { name: "attach button", design: '[aria-labelledby="at-h"] > button', built: '[aria-labelledby="at-h"] > button', props: ["marginTop", "minHeight", "fontSize", "fontWeight"] },
  { name: "access head", design: '[aria-labelledby="sa-h"] > div:first-child', built: '[aria-labelledby="sa-h"] .ss-switch-head', props: ["columnGap", "alignItems"] },
  { name: "access code field", design: "#sa-code", built: "#sa-code", props: ["minHeight", "fontSize"] },
  { name: "speaker link", design: "#sa-link", built: "#sa-link", props: ["minHeight", "fontSize", "color"] },
  { name: "what the speaker can add", design: '[aria-labelledby="sa-h"] h3', built: ".ss-h3-small", props: ["fontSize", "fontWeight", "color", "marginTop", "marginBottom"] },
  { name: "bullets", design: '[aria-labelledby="sa-h"] ul', built: ".ss-bullets", props: ["fontSize", "lineHeight", "color", "paddingLeft"] },
  { name: "option row", design: '[aria-labelledby="po-h"] > div > div', built: '[aria-labelledby="po-h"] .ss-row', props: ["paddingTop", "paddingBottom", "borderBottomColor", "borderBottomWidth", "columnGap"] },
  { name: "option name", design: '[aria-labelledby="po-h"] > div > div > div > div:first-child', built: '[aria-labelledby="po-h"] .ss-row-title', props: ["fontSize", "fontWeight", "color"] },
  { name: "option note", design: '[aria-labelledby="po-h"] > div > div > div > div:last-child', built: '[aria-labelledby="po-h"] .ss-row-note', props: ["fontSize", "lineHeight", "color"] },
  { name: "switch target", design: '[aria-labelledby="po-h"] .sw', built: '[aria-labelledby="po-h"] .sw', props: ["width", "height"] },
  { name: "switch track", design: '[aria-labelledby="po-h"] .sw[aria-checked="true"] > span', built: '[aria-labelledby="po-h"] .sw[aria-checked="true"] .sw-track', props: ["width", "height", "backgroundColor", "borderTopLeftRadius"] },
  { name: "requests go to", design: "#ns-to", built: "#ns-to", props: ["minHeight", "fontSize", "width"] },
  { name: "page address", design: '[aria-labelledby="pa-h"] span', built: ".ss-address span", props: ["fontSize", "color"] },
];

const PAGE_PARTS: DesignPart[] = [
  { name: "wrap", design: ".wrap", built: ".spk-wrap", props: ["maxWidth", "paddingLeft"] },
  { name: "header", design: "header", built: ".spk-header", props: ["paddingTop", "borderBottomColor", "borderBottomWidth"] },
  { name: "site name", design: "header a span", built: ".spk-brand-name", props: ["fontSize", "fontWeight", "letterSpacing", "color"] },
  { name: "header link", design: 'header a[href="Speakers.dc.html"]', built: ".spk-head-link", props: ["fontSize", "fontWeight", "color", "minHeight"] },
  { name: "header button", design: "header a.btn", built: ".spk-header .spk-btn", props: ["backgroundColor", "color", "minHeight", "fontSize", "fontWeight", "paddingLeft", "borderTopLeftRadius"] },
  { name: "hero grid", design: ".sec-hero .g2", built: ".spk-hero-grid", props: ["columnGap", "paddingTop", "paddingBottom", "gridTemplateColumns"] },
  { name: "pill", design: ".sec-hero .g2 > div > div:first-child", built: ".spk-pill", props: ["fontSize", "fontWeight", "letterSpacing", "textTransform", "color", "backgroundColor", "paddingLeft", "borderTopLeftRadius"] },
  { name: "name", design: "h1", built: ".spk-h1", props: ["fontSize", "fontWeight", "lineHeight", "letterSpacing", "color", "marginTop"] },
  { name: "role", design: "h1 + div", built: ".spk-role", props: ["fontSize", "fontWeight", "color", "marginTop"] },
  { name: "talk title", design: "h1 + div + p", built: ".spk-talk-title", props: ["fontSize", "fontWeight", "lineHeight", "color", "marginTop", "maxWidth"] },
  { name: "talk summary", design: "h1 + div + p + p", built: ".spk-talk-summary", props: ["fontSize", "lineHeight", "color", "marginTop"] },
  { name: "fact tile", design: "h1 + div + p + p + div > div", built: ".spk-fact", props: ["paddingTop", "paddingLeft", "borderTopColor", "borderTopLeftRadius", "backgroundColor", "columnGap"] },
  { name: "fact label", design: "h1 + div + p + p + div > div > div > div:first-child", built: ".spk-fact-label", props: ["fontSize", "fontWeight", "letterSpacing", "textTransform", "color"] },
  { name: "fact value", design: "h1 + div + p + p + div > div > div > div:last-child", built: ".spk-fact-value", props: ["fontSize", "fontWeight", "color", "marginTop"] },
  { name: "hero button", design: 'h1 ~ div a.btn[href="#next"]', built: ".spk-hero-buttons .spk-btn-accent", props: ["backgroundColor", "color", "minHeight", "fontSize", "fontWeight", "paddingLeft", "borderTopLeftRadius"] },
  { name: "meeting page button", design: 'h1 ~ div a.btn[href="MeetingPage.dc.html"]', built: ".spk-hero-buttons .spk-btn-outline", props: ["borderTopColor", "borderTopWidth", "color", "minHeight"] },
  { name: "photo frame", design: ".sec-hero div:has(> [data-picture-slot])", built: ".spk-photo", props: ["borderTopWidth", "borderTopColor", "borderTopLeftRadius", "boxShadow", "width"] },
  { name: "talk section", design: "section:nth-of-type(2)", built: '[data-section="talk"]', props: ["paddingTop", "paddingBottom", "backgroundColor"] },
  { name: "section bar", design: "section:nth-of-type(2) .wrap > div:first-child", built: '[data-section="talk"] .spk-bar', props: ["width", "height", "backgroundColor"] },
  { name: "section heading", design: "section:nth-of-type(2) h2", built: '[data-section="talk"] .spk-h2', props: ["fontSize", "fontWeight", "lineHeight", "letterSpacing", "color", "marginTop", "textAlign"] },
  { name: "talk paragraph", design: "section:nth-of-type(2) .g2 p", built: '[data-section="talk"] .spk-para', props: ["fontSize", "lineHeight", "color"] },
  { name: "takeaways", design: "section:nth-of-type(2) .g2 > div:last-child", built: ".spk-takeaways", props: ["paddingTop", "paddingLeft", "backgroundColor", "borderTopLeftRadius", "width"] },
  { name: "takeaways heading", design: "section:nth-of-type(2) h3", built: ".spk-takeaways h3", props: ["fontSize", "fontWeight", "color"] },
  { name: "takeaway", design: "section:nth-of-type(2) li", built: ".spk-takeaways li", props: ["fontSize", "lineHeight", "color", "columnGap"] },
  { name: "takeaway tick", design: "section:nth-of-type(2) li > span:first-child", built: ".spk-tick", props: ["width", "height", "backgroundColor", "color"] },
  { name: "own link", design: 'a[href="#website"]', built: ".spk-btn-link", props: ["minHeight", "fontSize", "fontWeight", "color", "borderTopColor", "backgroundColor", "paddingLeft"] },
  { name: "talk card", design: ".g3 > div", built: ".spk-talks .spk-card", props: ["paddingTop", "paddingLeft", "backgroundColor", "borderTopColor", "borderTopLeftRadius", "boxShadow"] },
  { name: "at this meeting", design: ".g3 > div > span", built: ".spk-here", props: ["backgroundColor", "color", "fontSize", "fontWeight", "paddingLeft", "marginBottom"] },
  { name: "talk card heading", design: ".g3 > div h3", built: ".spk-card h3", props: ["fontSize", "fontWeight", "lineHeight", "color", "marginTop"] },
  { name: "talk card text", design: ".g3 > div p", built: ".spk-card p", props: ["fontSize", "lineHeight", "color", "marginTop"] },
  { name: "best for", design: ".g3 > div > div:last-child", built: ".spk-best", props: ["fontSize", "color", "marginTop"] },
  { name: "resources waiting", design: "div:has(> span + div > h3)", built: ".spk-res-note", props: ["paddingTop", "paddingLeft", "borderTopColor", "borderTopLeftRadius", "backgroundColor", "columnGap"] },
  { name: "resources waiting heading", design: "div:has(> span + div > h3) h3", built: ".spk-res-note h3", props: ["fontSize", "fontWeight", "color"] },
  { name: "resources waiting text", design: "div:has(> span + div > h3) p", built: ".spk-res-note p", props: ["fontSize", "lineHeight", "color", "marginTop"] },
  { name: "next title", design: "#next h2", built: ".spk-next-title", props: ["fontSize", "fontWeight", "lineHeight", "letterSpacing", "color"] },
  { name: "next lead", design: "#next h2 + p", built: ".spk-next-lead", props: ["fontSize", "lineHeight", "color", "marginTop"] },
  { name: "step number", design: "#next ol li > span", built: ".spk-step-number", props: ["width", "height", "backgroundColor", "color", "fontSize", "fontWeight"] },
  { name: "step title", design: "#next ol li > div > div:first-child", built: ".spk-step-title", props: ["fontSize", "fontWeight", "color"] },
  { name: "step text", design: "#next ol li > div > div:last-child", built: ".spk-step-text", props: ["fontSize", "lineHeight", "color", "marginTop"] },
  { name: "form card", design: "#next .g2 > div:last-child", built: ".spk-form-card", props: ["paddingTop", "paddingLeft", "backgroundColor", "borderTopLeftRadius", "boxShadow", "width"] },
  { name: "form heading", design: "#next h3", built: ".spk-form-title", props: ["fontSize", "fontWeight", "color"] },
  { name: "form intro", design: "#next h3 + p", built: ".spk-form-intro", props: ["fontSize", "lineHeight", "color", "marginTop"] },
  { name: "form label", design: 'label[for="s-name"]', built: 'label[for="s-name"]', props: ["fontSize", "fontWeight", "color", "marginBottom"] },
  { name: "form field", design: "#s-name", built: "#s-name", props: ["minHeight", "fontSize", "color", "borderTopColor", "borderTopLeftRadius", "paddingLeft", "width"] },
  { name: "employees field", design: "#s-emp", built: "#s-emp", props: ["minHeight", "width"] },
  { name: "consent", design: "#next label:has(input[type=checkbox])", built: ".spk-consent", props: ["fontSize", "lineHeight", "color", "columnGap"] },
  { name: "submit", design: "#next button.btn", built: ".spk-submit", props: ["backgroundColor", "color", "minHeight", "fontSize", "fontWeight", "borderTopLeftRadius", "width"] },
  { name: "footer", design: "footer", built: ".spk-foot", props: ["backgroundColor", "color", "fontSize", "lineHeight", "paddingTop", "paddingBottom", "textAlign"] },
  { name: "footer link", design: "footer a", built: ".spk-foot a", props: ["color"] },
];

const LIST_PARTS: DesignPart[] = [
  { name: "hero text", design: ".sec-hero .wrap > div:last-child", built: ".spk-list-hero", props: ["paddingTop", "paddingBottom", "maxWidth"] },
  { name: "title", design: "h1", built: ".spk-list-title", props: ["fontSize", "fontWeight", "lineHeight", "letterSpacing", "color"] },
  { name: "lead", design: "h1 + p", built: ".spk-list-lead", props: ["fontSize", "lineHeight", "color", "marginTop"] },
  { name: "coming up section", design: "section:nth-of-type(2)", built: '[data-section="coming"]', props: ["paddingTop", "paddingBottom"] },
  { name: "section heading", design: "section:nth-of-type(2) h2", built: '[data-section="coming"] .spk-list-h2', props: ["fontSize", "fontWeight", "lineHeight", "letterSpacing", "color"] },
  { name: "cards", design: "section:nth-of-type(2) .g3", built: '[data-section="coming"] .spk-cards', props: ["marginTop", "columnGap"] },
  { name: "card", design: "section:nth-of-type(2) .g3 > a", built: '[data-section="coming"] .spk-person', props: ["paddingTop", "paddingLeft", "backgroundColor", "borderTopColor", "borderTopLeftRadius", "boxShadow", "width"] },
  { name: "photo", design: "section:nth-of-type(2) .g3 > a > div > div", built: '[data-section="coming"] .spk-person-photo', props: ["width", "height", "borderTopWidth", "borderTopColor", "borderTopLeftRadius"] },
  { name: "upcoming pill", design: "section:nth-of-type(2) .g3 > a > div > span", built: '[data-section="coming"] .spk-person-pill', props: ["backgroundColor", "color", "fontSize", "fontWeight", "paddingLeft", "borderTopLeftRadius"] },
  { name: "name", design: "section:nth-of-type(2) .g3 h3", built: '[data-section="coming"] .spk-person h3', props: ["fontSize", "fontWeight", "color", "marginTop"] },
  { name: "role", design: "section:nth-of-type(2) .g3 h3 + div", built: '[data-section="coming"] .spk-person-role', props: ["fontSize", "color", "marginTop"] },
  { name: "talk", design: "section:nth-of-type(2) .g3 p", built: '[data-section="coming"] .spk-person-talk', props: ["fontSize", "lineHeight", "color", "marginTop"] },
  { name: "date", design: "section:nth-of-type(2) .g3 p + div", built: '[data-section="coming"] .spk-person-date', props: ["fontSize", "fontWeight", "color", "paddingTop"] },
  { name: "past section", design: "section:nth-of-type(3)", built: '[data-section="past"]', props: ["paddingTop", "paddingBottom"] },
  { name: "past pill", design: "section:nth-of-type(3) .g3 > a > div > span", built: '[data-section="past"] .spk-person-pill', props: ["backgroundColor", "color", "fontSize", "fontWeight"] },
  { name: "closing", design: "section:nth-of-type(4)", built: ".spk-closing", props: ["paddingTop", "paddingBottom", "backgroundColor"] },
  { name: "closing heading", design: "section:nth-of-type(4) h2", built: ".spk-closing-title", props: ["fontSize", "fontWeight", "lineHeight", "color"] },
  { name: "closing text", design: "section:nth-of-type(4) p", built: ".spk-closing p", props: ["fontSize", "lineHeight", "color", "marginTop"] },
  { name: "closing button", design: "section:nth-of-type(4) a.btn", built: ".spk-closing .spk-btn", props: ["backgroundColor", "color", "minHeight", "fontSize", "fontWeight", "marginTop", "borderTopLeftRadius"] },
];

const ACCESS_PARTS: DesignPart[] = [
  { name: "top bar", design: "header", built: ".sa-bar", props: ["backgroundColor", "color"] },
  { name: "top bar inside", design: "header > div", built: ".sa-bar-inner", props: ["maxWidth", "paddingTop", "paddingLeft"] },
  { name: "site name", design: "header > div > div:first-child span", built: ".sa-brand span:last-child", props: ["fontSize", "fontWeight"] },
  { name: "speaker page for", design: "header > div > div:last-child", built: ".sa-for", props: ["fontSize", "color"] },
  { name: "page", design: "main:nth-of-type(2)", built: ".sa-page", props: ["maxWidth", "paddingTop", "paddingLeft"] },
  { name: "welcome", design: "main:nth-of-type(2) h1", built: ".sa-title", props: ["fontSize", "fontWeight", "lineHeight", "color"] },
  { name: "lead", design: "main:nth-of-type(2) h1 + p", built: ".sa-lead", props: ["fontSize", "lineHeight", "color", "marginTop", "maxWidth"] },
  { name: "send button", design: "main:nth-of-type(2) > div:first-child button:last-child", built: ".sa-head .btn-primary", props: ["backgroundColor", "color", "minHeight", "fontSize", "fontWeight"] },
  { name: "card", design: '[aria-labelledby="k1-h"]', built: '[aria-labelledby="k1-h"]', props: ["backgroundColor", "borderTopLeftRadius", "paddingTop", "paddingLeft", "width"] },
  { name: "talk box", design: '[aria-labelledby="k1-h"] > div:nth-child(2) > div', built: ".sa-talk", props: ["paddingTop", "paddingLeft", "borderTopColor", "borderTopLeftRadius", "backgroundColor"] },
  { name: "talk title field", design: "#sk-t1", built: "#sk-t1", props: ["minHeight", "fontSize", "width"] },
  { name: "covers field", design: "#sk-s1", built: "#sk-s1", props: ["height", "width"] },
  { name: "takeaway field", design: 'input[aria-label="Takeaway 1 for talk 1"]', built: 'input[aria-label="Takeaway 1 for talk 1"]', props: ["minHeight", "width"] },
  { name: "your page card", design: '[aria-labelledby="k5-h"]', built: '[aria-labelledby="k5-h"]', props: ["width", "paddingTop"] },
  { name: "next number", design: '[aria-labelledby="k6-h"] li > span:first-child', built: ".sa-next-number", props: ["width", "height", "backgroundColor", "color", "fontSize", "fontWeight"] },
  { name: "next text", design: '[aria-labelledby="k6-h"] li', built: ".sa-next li", props: ["fontSize", "lineHeight", "color", "columnGap"] },
];

const GATE_PARTS: DesignPart[] = [
  { name: "gate", design: "main:nth-of-type(1)", built: ".sa-gate", props: ["maxWidth", "paddingTop", "paddingLeft"] },
  { name: "gate card", design: "main:nth-of-type(1) .card", built: ".sa-gate-card", props: ["paddingTop", "paddingLeft", "paddingBottom", "borderTopLeftRadius"] },
  { name: "gate title", design: "main:nth-of-type(1) h1", built: ".sa-gate-title", props: ["fontSize", "fontWeight", "lineHeight", "color"] },
  { name: "gate lead", design: "main:nth-of-type(1) h1 + p", built: ".sa-gate-lead", props: ["fontSize", "lineHeight", "color", "marginTop"] },
  { name: "code field", design: "#sk-code", built: "#sk-code", props: ["minHeight", "fontSize", "letterSpacing", "width"] },
  { name: "continue", design: "main:nth-of-type(1) button", built: ".sa-continue", props: ["backgroundColor", "color", "minHeight", "fontSize", "width", "marginTop"] },
  { name: "no code", design: "main:nth-of-type(1) .help", built: ".sa-gate-help", props: ["fontSize", "color", "marginTop"] },
];

test.describe("matches the design", () => {
  test("SpeakerSetup.dc.html: the Speakers screen with a speaker open", async ({ page, browser }) => {
    await signIn(page, "ivy@e2e.test");
    // A speaker waiting for their details, for the third pill drawn.
    await addSpeaker(page, "Wes Waiting");
    await page.getByRole("switch", { name: "Let the speaker add to this page" }).click();
    await page.getByLabel("Access code").fill("waiting-1");
    await page.getByRole("button", { name: "Set code" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Code saved." })).toBeVisible();
    await editSpeaker(page, "Sam Rivera");
    await expect(page.locator('[aria-labelledby="ys-h"] .ss-pill-wait')).toHaveText("Waiting for speaker");
    await expectToMatchDesign(page, browser, "SpeakerSetup.dc.html", SETUP_PARTS);
  });

  test("SpeakerPage.dc.html: the speaker page before the meeting", async ({ browser }) => {
    const guest = await visitor(browser);
    await guest.goto(at("india", "/speakers/sam-rivera"));
    await expectToMatchDesign(guest, browser, "SpeakerPage.dc.html", PAGE_PARTS, "h1");
    await guest.context().close();
  });

  test("Speakers.dc.html: the site's Speakers page", async ({ browser }) => {
    const guest = await visitor(browser);
    await guest.goto(at("india", "/speakers"));
    await guest.getByRole("button", { name: "Check out our past speakers" }).click();
    await expect(guest.locator('[data-section="past"]')).toBeVisible();
    await expectToMatchDesign(guest, browser, "Speakers.dc.html", LIST_PARTS, "h1");
    await guest.context().close();
  });

  test("SpeakerAccess.dc.html: the code, then the speaker's own page", async ({ browser }) => {
    const speaker = await visitor(browser, { address: "198.51.100.50" });
    await speaker.goto(at("india", "/speakers/sam-rivera/edit"));
    // The drawing opens on the speaker's page; its code screen is shown by hand.
    await expectToMatchDesign(speaker, browser, "SpeakerAccess.dc.html", GATE_PARTS, "main:nth-of-type(2) h1", async (design) => {
      await design.evaluate(() => {
        const [gate, own] = Array.from(document.querySelectorAll("main"));
        (gate as HTMLElement).style.display = "block";
        (own as HTMLElement).style.display = "none";
      });
    });
    await speaker.getByLabel("Access code").fill("river-42");
    await speaker.getByRole("button", { name: "Continue" }).click();
    await expect(speaker.getByRole("heading", { name: "Welcome, Sam" })).toBeVisible();
    await expectToMatchDesign(speaker, browser, "SpeakerAccess.dc.html", ACCESS_PARTS, "main:nth-of-type(2) h1");
    await speaker.context().close();
  });
});
