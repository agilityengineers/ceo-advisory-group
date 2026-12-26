import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_PORT } from "../../playwright.config";
import { acceptDialogs, answered, expectAccessible, expectNotFound, expectToMatchDesign, fakeServices, open, ready, sidebarLinks, signIn, type DesignPart } from "./helpers";

/**
 * Events, end to end: the Events screen, the drawn form, an event's
 * sign-ups, the private preview, the public page at /events/<page name>
 * with its sign-up form, and a chair from another group co-hosting.
 *
 * It happens on "juliet": chair jo, co-chair jay, assistant jen (the
 * usual two screens) and assistant jill (given Events), with one
 * published speaker page. "kilo" is kim's site; kim co-hosts. lou has no
 * site at all. Runs in order; each test builds on the one before.
 */
test.describe.configure({ mode: "serial" });

const LIST = "/dashboard/juliet/events";
const NEW = `${LIST}/new`;
const at = (slug: string, pathname = "/") => `http://${slug}.localhost:${E2E_PORT}${pathname}`;
const dateIn = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const PHOTO = path.resolve("design/assets", "7415b814eed392b07bcd930c7a993206.jpg");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

/** The events made along the way, by name. */
const ids: Record<string, string> = {};

/** A visitor: a fresh browser with nobody signed in, at their own address so the form limit counts them alone. */
async function visitor(browser: Browser, options: { width?: number; address?: string; scripts?: boolean } = {}) {
  const context = await browser.newContext({
    viewport: { width: options.width ?? 1440, height: 900 },
    javaScriptEnabled: options.scripts ?? true,
    extraHTTPHeaders: options.address ? { "x-forwarded-for": options.address } : undefined,
  });
  return context.newPage();
}

async function switchFeature(browser: Browser, name: string, site: string, on: boolean) {
  const admin = await browser.newContext();
  const owner = await admin.newPage();
  await signIn(owner, "owner@e2e.test");
  await open(owner, "/admin/sites");
  const feature = owner.getByRole("switch", { name: `${name} for ${site}.localhost` });
  if ((await feature.getAttribute("aria-checked")) !== String(on)) await answered(owner, () => feature.click());
  await expect(feature).toHaveAttribute("aria-checked", String(on));
  await expect(feature).not.toHaveAttribute("data-busy", "true");
  await admin.close();
}

const section = (page: Page, name: string) => page.getByRole("switch", { name: `Show ${name}`, exact: true });

async function saveDraft(page: Page) {
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Draft saved. Visitors see your changes once you publish." })).toBeVisible();
  await expect(page.locator(".es")).toHaveAttribute("data-dirty", "false");
}

async function publish(page: Page) {
  await page.getByRole("button", { name: "Publish event" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Published. This is now what visitors see." })).toBeVisible();
  await expect(page.locator(".es")).toHaveAttribute("data-status", "published");
  await expect(page.locator(".es")).toHaveAttribute("data-dirty", "false");
}

async function addSession(page: Page, session: { title: string; day?: string; time?: string; speaker: string; name?: string; detail?: string }) {
  await page.getByRole("button", { name: "Add a session" }).click();
  const sheet = page.getByRole("dialog", { name: "Add a session" });
  await sheet.getByLabel("Session title").fill(session.title);
  if (session.day) await sheet.getByLabel("Day", { exact: true }).selectOption({ label: session.day });
  if (session.time) await sheet.getByLabel("Time", { exact: true }).fill(session.time);
  await sheet.getByLabel("Speaker", { exact: true }).selectOption({ label: session.speaker });
  if (session.name) await sheet.getByLabel(/^Speaker name/).fill(session.name);
  if (session.detail) await sheet.getByLabel(/^Title and company/).fill(session.detail);
  await sheet.getByRole("button", { name: "Add the session" }).click();
  await expect(sheet).toBeHidden();
}

async function details(page: Page, event: { name: string; start: string; end?: string; startTime?: string; endTime?: string; where: string; slug: string }) {
  await page.getByLabel("Event name").fill(event.name);
  await page.getByLabel("Short description").fill(`${event.name}: a day with peers on what matters most.`);
  await page.getByLabel("Start date").fill(event.start);
  if (event.end) await page.getByLabel("End date").fill(event.end);
  if (event.startTime) await page.getByLabel("Start time").fill(event.startTime);
  if (event.endTime) await page.getByLabel("End time").fill(event.endTime);
  await page.getByLabel("Venue address or Zoom link").fill(event.where);
  await page.locator("#ua-slug").fill(event.slug);
}

/** Fills the sign-up form with a whole, good sign-up. */
async function fillSignup(page: Page, name: string, email: string) {
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Mobile phone").fill("(404) 555-0100");
  await page.getByLabel("Company").fill("Guest Co");
  await page.getByLabel("Title").fill("Chief Executive");
  await page.getByLabel("I am a").selectOption("Guest");
  await page.getByLabel("My group or chair").selectOption("I am not a member yet");
  await page.getByLabel("I agree to be contacted about this event.").check();
}

/* ------------------------------------------------------------------ who may open it */

test("Events is for the people who may edit this site's events, and only while it is on", async ({ page, browser }) => {
  // Each person signs in once, which makes them a member of their site.
  for (const email of ["jay@e2e.test", "jen@e2e.test", "kim@e2e.test", "jill@e2e.test"]) await signIn(page, email);

  // jill was given Events by her chair.
  expect(await sidebarLinks(page)).toEqual(["Events", "Guests & leads"]);
  await open(page, LIST);
  await expect(page.getByRole("heading", { level: 1, name: "Events" })).toBeVisible();
  await expect(page.getByText("No events yet. Choose New event to make your first one.")).toBeVisible();

  // jen has the usual two screens: no Events.
  await signIn(page, "jen@e2e.test");
  expect(await sidebarLinks(page)).not.toContain("Events");
  await expectNotFound(page, LIST);
  await expectNotFound(page, NEW);

  // Another site's chair.
  await signIn(page, "bob@e2e.test");
  await expectNotFound(page, LIST);

  // A site with Events off has no screen.
  await signIn(page, "alice@e2e.test");
  expect(await sidebarLinks(page)).not.toContain("Events");
  await expectNotFound(page, "/dashboard/alpha/events");

  // Signed out: sent to sign in. The dashboard does not exist on a site's own address.
  await page.context().clearCookies();
  await page.goto(LIST);
  await expect(page).toHaveURL(/\/sign-in/);
  const guest = await visitor(browser);
  expect((await guest.goto(at("juliet", LIST)))?.status()).toBe(404);
  await guest.context().close();
});

/* ------------------------------------------------------------------ the form, as drawn */

test("the new event form holds everything drawn", async ({ page }) => {
  await signIn(page, "jo@e2e.test");
  await open(page, NEW);
  await expect(page.locator(".page-kicker")).toHaveText("Events");
  await expect(page.getByRole("heading", { level: 1, name: "New event" })).toBeVisible();
  // Partners are off for this site: no step 4.
  await expect(page.getByRole("heading", { level: 2 })).toHaveText([
    "1. Event details",
    "2. Who it is for",
    "3. Sessions and speakers",
    "After the event",
    "Hosts",
    "Sign-up",
    "Page sections",
    "Page address",
  ]);
  await expect(page.getByLabel("How people attend")).toHaveValue("in_person");
  await expect(page.getByRole("checkbox", { name: "All my groups" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: /^Guests and prospects/ })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: /^Partner invitees/ })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: /^Jo Chair/ })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: /^Jay Cochair/ })).toBeChecked();
  await expect(page.getByRole("radio", { name: /^Instant confirmation/ })).toBeChecked();
  await expect(page.getByRole("switch", { name: "Limit seats" })).toBeChecked();
  await expect(page.getByRole("switch", { name: "Waitlist" })).toBeChecked();
  await expect(page.getByText("Events are free. Paid tickets are not part of this version.")).toBeVisible();
  for (const name of ["Schedule", "Speakers", "Recap and photos"]) await expect(section(page, name)).toBeChecked();
  await expect(section(page, "Partners and sponsors")).toHaveCount(0);
  await expect(page.locator(".es-table tbody th")).toHaveText(["Welcome and opening", "Closing and next steps"]);
  // The address follows the name until a name of its own is typed.
  await page.getByLabel("Event name").fill("Leadership Summit");
  await expect(page.locator("#ua-slug")).toHaveValue("leadership-summit");
  // Turning Limit seats off hides the number and the waitlist.
  await page.getByRole("switch", { name: "Limit seats" }).click();
  await expect(page.getByLabel("Number of seats")).toHaveCount(0);
  await expect(page.getByRole("switch", { name: "Waitlist" })).toHaveCount(0);
  await expectAccessible(page);

  // Publishing without a date, a place or seats says what is missing, field by field.
  await page.getByRole("switch", { name: "Limit seats" }).click();
  await page.getByRole("button", { name: "Publish event" }).click();
  await expect(page.locator(".notice-error")).toHaveText("Not published yet. Check the fields marked below.");
  await expect(page.getByText("Choose the event's start date. An event page always shows its date.")).toBeVisible();
  await expect(page.getByText("Enter the venue address or Zoom link. An event page always shows where it is.")).toBeVisible();
  await expect(page.getByText("Enter the number of seats, or switch Limit seats off.")).toBeVisible();
  // The draft was saved all the same.
  await expect(page).toHaveURL(/\/dashboard\/juliet\/events\/[0-9a-f-]{36}$/);
  ids.summit = page.url().split("/").pop()!;
});

/* ------------------------------------------------------------------ a two-day event, instant, with seats and a waitlist */

test("a two-day event is made and published, with a speaker page on a session", async ({ page, browser }) => {
  await signIn(page, "jo@e2e.test");
  await open(page, `${LIST}/${ids.summit}`);
  await expect(page.getByRole("heading", { level: 1, name: "Edit event" })).toBeVisible();
  await details(page, { name: "Leadership Summit", start: dateIn(30), end: dateIn(31), startTime: "08:30", endTime: "16:00", where: "Alpharetta Conference Center, 100 Main St", slug: "leadership-summit" });
  await page.getByLabel("Number of seats").fill("2");
  await addSession(page, { title: "Leading through change", day: "Day 2", time: "10:00", speaker: "Sam Speaker" });
  await addSession(page, { title: "Panel of members", day: "Day 2", time: "13:00", speaker: "Someone else", name: "Pat Panelist", detail: "CEO, Panel Co" });
  // The day of a session can be changed in the table, and the rest of it in its own sheet.
  await page.getByLabel("Day for Closing and next steps").selectOption("Day 2");
  await page.getByRole("button", { name: "Edit Closing and next steps" }).click();
  const closing = page.getByRole("dialog", { name: "Edit the session" });
  await expect(closing.getByLabel("Day", { exact: true })).toHaveValue("2");
  await closing.getByLabel("Time", { exact: true }).fill("15:30");
  await closing.getByRole("button", { name: "Done" }).click();
  await expect(page.locator(".es-table tbody tr").filter({ hasText: "Closing and next steps" })).toContainText("3:30 PM");
  await publish(page);
  await expect(page.getByTestId("event-state")).toContainText("juliet.localhost/events/leadership-summit");

  // Preview shows the draft behind sign-in.
  await page.getByLabel("Short description").fill("Changed in the draft only.");
  await page.getByRole("button", { name: "Preview page" }).click();
  await expect(page).toHaveURL(new RegExp(`/preview/juliet/events/${ids.summit}$`));
  await expect(page.getByText("Changed in the draft only.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Preview" })).toBeVisible();

  const guest = await visitor(browser);
  await guest.goto(at("juliet", "/events/leadership-summit"));
  await expect(guest.getByRole("heading", { level: 1, name: "Leadership Summit" })).toBeVisible();
  // Visitors still read the published copy.
  await expect(guest.getByText("Changed in the draft only.")).toHaveCount(0);
  await expect(guest.locator(".evt-pill")).toHaveText("Event");
  await expect(guest.getByRole("list", { name: "Open to" }).getByRole("listitem")).toHaveText(["All Juliet CEO Group members", "Other chairs' groups", "Guests and prospects"]);
  await expect(guest.locator('[data-fact="dates"] .evt-fact-value')).toContainText(" to ");
  await expect(guest.locator('[data-fact="time"] .evt-fact-value')).toHaveText(/^8:30 AM to 4:00 PM E[SD]T$/);
  await expect(guest.locator('[data-fact="location"] .evt-fact-value')).toHaveText("Alpharetta Conference Center, 100 Main St");
  await expect(guest.locator('[data-fact="seats"] .evt-fact-value')).toHaveText("2 seats left");
  await expect(guest.locator(".evt-hosted-names")).toHaveText("Jo Chair & Jay Cochair, Vistage Co-Chairs");
  await expect(guest.locator(".evt-header").getByRole("link", { name: "Register" })).toBeVisible();
  await expect(guest.getByRole("heading", { level: 2, name: "Register for this event" })).toBeVisible();
  // Two days, side by side; the sessions of each day in time order.
  await expect(guest.locator(".evt-day-head")).toHaveCount(2);
  await expect(guest.locator(".evt-day").nth(1).locator(".evt-session-title")).toHaveText(["Leading through change", "Panel of members", "Closing and next steps"]);
  await expect(guest.locator(".evt-day").nth(1).locator(".evt-session-who").first()).toHaveText("Sam Speaker, Founder, Steady Co");
  // The speaker page gives its session a Meet the speaker link; the speaker page lists the event.
  const speaker = guest.locator(".evt-speaker").filter({ hasText: "Sam Speaker" });
  await expect(speaker.getByRole("link", { name: "Meet the speaker" })).toHaveAttribute("href", "/speakers/sam-speaker");
  await expect(guest.locator(".evt-speaker").filter({ hasText: "Pat Panelist" }).getByRole("link")).toHaveCount(0);
  await speaker.getByRole("link", { name: "Meet the speaker" }).click();
  await expect(guest.getByRole("heading", { level: 1, name: "Sam Speaker" })).toBeVisible();
  await expect(guest.locator(".spk-pill")).toHaveText("Guest speaker · Leadership Summit");
  await expect(guest.getByRole("link", { name: "See the event page" })).toHaveAttribute("href", "/events/leadership-summit");
  await guest.context().close();

  // The Speakers screen lists the event under Attached to.
  await open(page, "/dashboard/juliet/speakers");
  await page.getByRole("link", { name: /^Edit Sam Speaker/ }).click();
  await expect(page.getByText(/^Event · /)).toBeVisible();

  // A draft is not found.
  await open(page, NEW);
  await details(page, { name: "Draft only", start: dateIn(40), where: "Online", slug: "draft-only" });
  await saveDraft(page);
  const stranger = await visitor(browser);
  expect((await stranger.goto(at("juliet", "/events/draft-only")))?.status()).toBe(404);
  await stranger.context().close();
});

test("people register, fill the seats, then join the waitlist; the hosts work the sign-ups", async ({ page, browser }) => {
  const first = await visitor(browser, { address: "203.0.113.11" });
  await first.goto(at("juliet", "/events/leadership-summit"));
  await ready(first);
  await expectAccessible(first);
  await fillSignup(first, "Ann One", "ann@example.com");
  await first.getByRole("button", { name: "Register" }).click();
  await expect(first.getByRole("heading", { level: 2, name: "You are registered" })).toBeVisible();
  await expect(first.getByText("A confirmation is on its way to your inbox.")).toBeVisible();
  await expectAccessible(first);
  // "Sign up someone else" starts again.
  await first.getByRole("link", { name: "Sign up someone else" }).click();
  await expect(first.getByRole("heading", { level: 2, name: "Register for this event" })).toBeVisible();
  await first.context().close();

  // Without scripts, the form still works.
  const plain = await visitor(browser, { address: "203.0.113.12", scripts: false });
  await plain.goto(at("juliet", "/events/leadership-summit"));
  await fillSignup(plain, "Ben Two", "ben@example.com");
  await plain.getByRole("button", { name: "Register" }).click();
  await expect(plain.getByRole("heading", { level: 2, name: "You are registered" })).toBeVisible();
  await plain.context().close();

  // Full: the page says so, and the form becomes the waitlist.
  const third = await visitor(browser, { address: "203.0.113.13" });
  await third.goto(at("juliet", "/events/leadership-summit"));
  await expect(third.locator('[data-fact="seats"] .evt-fact-value')).toHaveText("Full. Waitlist open.");
  await expect(third.locator(".evt-header").getByRole("link", { name: "Join the waitlist" })).toBeVisible();
  await expect(third.getByRole("heading", { level: 2, name: "Join the waitlist" })).toBeVisible();
  await expect(third.getByText("This event is full. Add your name and we will email you if a seat opens up.")).toBeVisible();
  await ready(third);
  await expectAccessible(third);
  await fillSignup(third, "Cal Three", "cal@example.com");
  await third.getByRole("button", { name: "Join the waitlist" }).click();
  await expect(third.getByRole("heading", { level: 2, name: "You are on the waitlist" })).toBeVisible();
  await third.context().close();

  // Each person was told, and the hosts heard about each sign-up.
  const sent = (await fakeServices(page.request)).sent;
  expect(sent.filter((mail) => mail.to === "ann@example.com").map((mail) => mail.subject)).toContain("You are registered: Leadership Summit");
  expect(sent.filter((mail) => mail.to === "cal@example.com").map((mail) => mail.subject)).toContain("You are on the waitlist: Leadership Summit");
  // The hosts ticked, and the assistants who work the board.
  expect([...new Set(sent.filter((mail) => mail.subject === "New event sign-up: Cal Three").map((mail) => mail.to))].sort()).toEqual([
    "jay@e2e.test",
    "jen@e2e.test",
    "jill@e2e.test",
    "jo@e2e.test",
  ]);

  // The list counts them against the seats.
  await signIn(page, "jo@e2e.test");
  await open(page, LIST);
  const row = page.locator("tbody tr").filter({ hasText: "Leadership Summit" });
  await expect(row.getByRole("link", { name: /^Sign-ups for Leadership Summit/ })).toHaveText("2 of 2 seats");
  await expect(row).toContainText("1 on the waitlist");
  await expect(row.locator(".pill")).toHaveText("Published");
  await expectAccessible(page);
  await row.getByRole("link", { name: /^Sign-ups for Leadership Summit/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Sign-ups for Leadership Summit" })).toBeVisible();
  await expect(page.getByTestId("seat-count")).toContainText("2 of 2 seats taken · Full");
  await ready(page);
  await expectAccessible(page);
  // While full, nobody can be moved into a seat.
  await expect(page.getByRole("button", { name: "Move to a seat: Cal Three" })).toBeDisabled();
  acceptDialogs(page);
  await page.getByRole("button", { name: "Cancel seat: Ann One" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Cancelled. The seat is free again" })).toBeVisible();
  await page.getByRole("button", { name: "Move to a seat: Cal Three" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Moved to a seat." })).toBeVisible();
  await expect(page.locator("tbody tr").filter({ hasText: "Cal Three" }).locator(".pill")).toHaveText("Confirmed");
  await expect(page.locator("tbody tr").filter({ hasText: "Ann One" }).locator(".pill")).toHaveText("Cancelled");
  const after = (await fakeServices(page.request)).sent;
  expect(after.filter((mail) => mail.to === "cal@example.com").map((mail) => mail.subject)).toContain("Your seat is confirmed: Leadership Summit");
  expect(after.filter((mail) => mail.to === "ann@example.com").map((mail) => mail.subject)).toContain("Your seat is cancelled: Leadership Summit");

  // Every sign-up is on the Guests & leads board too.
  await open(page, "/dashboard/juliet/leads");
  await expect(page.getByText("Event page · Leadership Summit").first()).toBeVisible();
});

/* ------------------------------------------------------------------ a one-day event, request and approve */

test("a one-day event takes requests that a host approves", async ({ page, browser }) => {
  // jill, an assistant given Events, makes this one.
  await signIn(page, "jill@e2e.test");
  await open(page, NEW);
  await details(page, { name: "Members Breakfast", start: dateIn(20), startTime: "07:30", endTime: "09:00", where: "https://zoom.us/j/123456789", slug: "members-breakfast" });
  await page.getByRole("radio", { name: /^Request, host approves/ }).check();
  await page.getByRole("switch", { name: "Limit seats" }).click();
  // Only a chair or co-chair can give another chair access.
  await expect(page.getByLabel("Invite another chair to co-host")).toHaveCount(0);
  await publish(page);
  ids.breakfast = page.url().split("/").pop()!;
  await expect(page.getByText("Only the chair or co-chair can invite another chair to co-host.")).toBeVisible();

  const guest = await visitor(browser, { address: "203.0.113.21" });
  await guest.goto(at("juliet", "/events/members-breakfast"));
  await expect(guest.locator('[data-fact="dates"] .evt-fact-value')).not.toContainText(" to ");
  await expect(guest.locator('[data-fact="location"] a')).toHaveAttribute("href", "https://zoom.us/j/123456789");
  await expect(guest.locator('[data-fact="seats"]')).toHaveCount(0);
  await expect(guest.locator(".evt-day")).toHaveCount(1);
  await expect(guest.locator(".evt-days-one")).toBeVisible();
  await expect(guest.getByRole("heading", { level: 2, name: "Request a seat" })).toBeVisible();
  await expect(guest.getByText("Tell us a little about you. Your host will review your request and confirm your seat.")).toBeVisible();
  await fillSignup(guest, "Dee Four", "dee@example.com");
  await guest.getByRole("button", { name: "Request my seat" }).click();
  await expect(guest.getByRole("heading", { level: 2, name: "Request received" })).toBeVisible();
  await expect(guest.getByText("Your host will review your request and confirm your seat by email.")).toBeVisible();
  await expectAccessible(guest);
  await guest.context().close();

  await open(page, `${LIST}/${ids.breakfast}/sign-ups`);
  const row = page.locator("tbody tr").filter({ hasText: "Dee Four" });
  await expect(row.locator(".pill")).toHaveText("Waiting for approval");
  await page.getByRole("button", { name: "Approve: Dee Four" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Approved." })).toBeVisible();
  await expect(row.locator(".pill")).toHaveText("Confirmed");
  const sent = (await fakeServices(page.request)).sent;
  expect(sent.filter((mail) => mail.to === "dee@example.com").map((mail) => mail.subject).slice(-2)).toEqual(["Request received: Members Breakfast", "Your seat is confirmed: Members Breakfast"]);
});

/* ------------------------------------------------------------------ after the event */

test("after the event the page shows that it has ended, and the recap", async ({ page, browser }) => {
  await signIn(page, "jo@e2e.test");
  await open(page, NEW);
  await details(page, { name: "Spring Retreat", start: dateIn(-3), where: "Lake Lanier Lodge", slug: "spring-retreat" });
  await page.getByRole("switch", { name: "Limit seats" }).click();
  await page.getByLabel("Recap", { exact: true }).fill("Forty members came. We worked on succession plans.\n\nEveryone left with one decision to make this quarter.");
  await page.locator('input[aria-label="Choose an event photo"]').setInputFiles(PHOTO);
  await expect(page.getByText("Photo added. Save to keep it on the page.")).toBeVisible();
  await publish(page);

  const guest = await visitor(browser);
  await guest.goto(at("juliet", "/events/spring-retreat"));
  await expect(guest.getByRole("heading", { level: 2, name: "This event has ended" })).toBeVisible();
  await expect(guest.getByText("Thank you to everyone who joined us. The recap and photos are further down this page.")).toBeVisible();
  await expect(guest.getByRole("form")).toHaveCount(0);
  await expect(guest.getByLabel("Full name")).toHaveCount(0);
  await expect(guest.locator(".evt-header").getByRole("link", { name: "See the recap" })).toHaveAttribute("href", "#recap");
  await expect(guest.getByRole("heading", { level: 2, name: "Event recap" })).toBeVisible();
  await expect(guest.locator(".evt-recap-text")).toHaveText(["Forty members came. We worked on succession plans.", "Everyone left with one decision to make this quarter."]);
  await expect(guest.locator(".evt-recap-photos img")).toHaveCount(1);
  await ready(guest);
  await expectAccessible(guest);

  // With Recap and photos switched off, the ended page keeps no recap.
  await section(page, "Recap and photos").click();
  await publish(page);
  await guest.reload();
  await expect(guest.getByRole("heading", { level: 2, name: "This event has ended" })).toBeVisible();
  await expect(guest.getByRole("heading", { level: 2, name: "Event recap" })).toHaveCount(0);
  await guest.context().close();

  await open(page, LIST);
  await expect(page.locator("tbody tr").filter({ hasText: "Spring Retreat" }).locator(".pill")).toHaveText("Ended");
});

/* ------------------------------------------------------------------ partners */

test("partners show only while the super admin has them on for the site", async ({ page, browser }) => {
  await switchFeature(browser, "Event partners and sponsors", "juliet", true);
  await signIn(page, "jo@e2e.test");
  await open(page, `${LIST}/${ids.summit}`);
  await expect(page.getByRole("heading", { level: 2, name: "4. Partners" })).toBeVisible();
  await expect(page.getByText("Turned on for your site")).toBeVisible();
  await expect(section(page, "Partners and sponsors")).toBeChecked();
  await expect(page.getByRole("checkbox", { name: /^Partner invitees/ })).toBeChecked();

  await page.getByRole("button", { name: "Add a partner" }).click();
  const sheet = page.getByRole("dialog", { name: "Add a partner" });
  await sheet.getByLabel("Partner name").fill("Acme Bank");
  await sheet.getByLabel("Website").fill("https://acme.example.com");
  await sheet.getByLabel("Short description").fill("Acme Bank hosts the evening reception.");
  await sheet.getByLabel("Level").selectOption("presenting");
  await sheet.locator('input[aria-label="Choose a logo"]').setInputFiles({ name: "acme.png", mimeType: "image/png", buffer: PNG });
  await expect(sheet.getByText("Logo added. Save the event to keep it.")).toBeVisible();
  await sheet.getByRole("button", { name: "Add the partner" }).click();
  await page.getByRole("button", { name: "Add a partner" }).click();
  const second = page.getByRole("dialog", { name: "Add a partner" });
  await second.getByLabel("Partner name").fill("Beta Advisors");
  await second.getByLabel("Website").fill("beta.example.com");
  await second.getByRole("button", { name: "Add the partner" }).click();
  await expect(page.getByLabel("Level for Acme Bank")).toHaveValue("presenting");
  await expect(page.getByLabel("Role for Beta Advisors")).toHaveValue("sponsor");
  await addSession(page, { title: "A word from our partner", day: "Day 1", time: "12:00", speaker: "Acme Bank", name: "Ada Banker", detail: "CEO, Acme Bank" });
  await publish(page);

  const guest = await visitor(browser);
  await guest.goto(at("juliet", "/events/leadership-summit"));
  await expect(guest.getByRole("heading", { level: 2, name: "Partners and sponsors" })).toBeVisible();
  await expect(guest.locator(".evt-presenting-label")).toHaveText("Presenting partner");
  await expect(guest.locator(".evt-presenting h3")).toHaveText("Acme Bank");
  await expect(guest.getByRole("link", { name: /^Visit Acme Bank/ })).toHaveAttribute("href", "https://acme.example.com/");
  await expect(guest.locator(".evt-presenting-logo img")).toBeVisible();
  await expect(guest.locator(".evt-supporting-label")).toHaveText("Supporting partners");
  await expect(guest.locator(".evt-supporter").getByRole("link", { name: /^Beta Advisors/ })).toHaveAttribute("href", "https://beta.example.com/");
  await expect(guest.locator(".evt-speaker").filter({ hasText: "Ada Banker" }).locator(".evt-partner-tag")).toHaveText("Partner speaker");
  await expect(guest.getByRole("list", { name: "Open to" }).getByRole("listitem").last()).toHaveText("Partner invitees");
  await expect(guest.getByLabel("I am a").locator("option")).toHaveText(["Select one", "Vistage member", "Guest", "Partner invitee"]);
  await ready(guest);
  await expectAccessible(guest);

  // Off again: the step and the section go, and the partner speaker loses the tag.
  await switchFeature(browser, "Event partners and sponsors", "juliet", false);
  await guest.reload();
  await expect(guest.getByRole("heading", { level: 2, name: "Partners and sponsors" })).toHaveCount(0);
  await expect(guest.locator(".evt-partner-tag")).toHaveCount(0);
  await expect(guest.getByRole("list", { name: "Open to" }).getByRole("listitem").filter({ hasText: "Partner invitees" })).toHaveCount(0);
  await guest.context().close();
  await page.reload();
  await expect(page.getByRole("heading", { level: 2, name: "4. Partners" })).toHaveCount(0);
  await expect(section(page, "Partners and sponsors")).toHaveCount(0);
  // Saving still works, and the partners are kept for when the feature returns.
  await saveDraft(page);
});

/* ------------------------------------------------------------------ co-hosts */

test("a chair from another group is invited, accepts, works on the event, and reaches nothing else", async ({ page, browser }) => {
  await signIn(page, "jo@e2e.test");
  await open(page, `${LIST}/${ids.summit}`);
  await page.getByLabel("Invite another chair to co-host").fill("kim@e2e.test");
  await page.getByRole("button", { name: "Send invite" }).click();
  await expect(page.getByText("Invite sent to kim@e2e.test. They can work on this event once they accept.")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /^kim@e2e.test · Chair of another group, invite sent/ })).toBeChecked();
  // Kim has other mail too, such as the welcome from when she first signed in.
  const invitation = (await fakeServices(page.request)).sent.find((mail) => mail.to === "kim@e2e.test" && /co-host/.test(mail.subject));
  expect(invitation?.subject).toMatch(/invited you to co-host Leadership Summit$/);

  // kim signs in and finds the invitation waiting.
  const kim = await (await browser.newContext()).newPage();
  await signIn(kim, "kim@e2e.test");
  await expect(kim).toHaveURL(/\/co-host$/);
  await expect(kim.getByRole("heading", { level: 2, name: "Invitations to co-host" })).toBeVisible();
  await ready(kim);
  await expectAccessible(kim);
  await kim.getByRole("button", { name: "Accept Leadership Summit" }).click();
  await expect(kim).toHaveURL(new RegExp(`/co-host/juliet/${ids.summit}$`));
  await expect(kim.getByRole("heading", { level: 1, name: "Edit event" })).toBeVisible();
  // Her frame: the event, her own site, and sign out. Nothing of juliet's dashboard.
  expect(await sidebarLinks(kim)).toEqual(["Invitations and events", "Leadership Summit", "Kilo Leaders"]);
  await expect(kim.getByRole("checkbox", { name: /^Kim Chair · You, chair of another group/ })).toBeDisabled();
  await expect(kim.getByLabel("Invite another chair to co-host")).toHaveCount(0);
  await ready(kim);
  await expectAccessible(kim);

  // She edits and publishes the event, and works its sign-ups.
  await kim.getByLabel("Short description").fill("Two days with peers on leading through change, hosted with Kilo Leaders.");
  await publish(kim);
  await kim.getByRole("link", { name: /^Sign-ups:/ }).click();
  await expect(kim).toHaveURL(new RegExp(`/co-host/juliet/${ids.summit}/sign-ups$`));
  await expect(kim.getByRole("heading", { level: 1, name: "Sign-ups for Leadership Summit" })).toBeVisible();
  await expect(kim.locator("tbody tr")).toHaveCount(3);
  await ready(kim);
  await expectAccessible(kim);

  // Anything else of juliet is not found: other events, the board, the settings, the previews.
  for (const path of [
    LIST,
    NEW,
    `${LIST}/${ids.summit}`,
    `${LIST}/${ids.breakfast}`,
    `/co-host/juliet/${ids.breakfast}`,
    `/co-host/juliet/${ids.breakfast}/sign-ups`,
    `/preview/juliet/events/${ids.breakfast}`,
    "/preview/juliet",
    "/dashboard/juliet/leads",
    "/dashboard/juliet/profile",
    "/dashboard/juliet/team",
    "/dashboard/juliet/speakers",
    "/dashboard/juliet/meetings",
  ]) {
    await expectNotFound(kim, path);
  }
  // The preview of her own event opens.
  expect((await kim.goto(`/preview/juliet/events/${ids.summit}`))?.status()).toBe(200);

  // On her own site, the Events screen lists the event she co-hosts.
  await open(kim, "/dashboard/kilo/events");
  await expect(kim.getByRole("heading", { level: 2, name: "Events you co-host" })).toBeVisible();
  await expect(kim.getByRole("link", { name: "Open Leadership Summit" })).toHaveAttribute("href", `/co-host/juliet/${ids.summit}`);

  // The public page names her as a host, linked to where her own site sends "About the chair": here, her Vistage page.
  await open(kim, "/dashboard/kilo/chair-page");
  await kim.getByRole("radio", { name: /^The page Vistage provides/ }).click();
  await kim.getByRole("button", { name: "Save", exact: true }).click();
  await expect(kim.getByText("Saved. Your site now sends people to your Vistage page.")).toBeVisible();
  const guest = await visitor(browser);
  await guest.goto(at("juliet", "/events/leadership-summit"));
  await expect(guest.locator(".evt-hosted-names")).toHaveText("Jo Chair, Jay Cochair & Kim Chair (opens in a new tab), Vistage Chairs");
  await expect(guest.locator(".evt-hosted-names").getByRole("link", { name: /^Kim Chair/ })).toHaveAttribute("href", "https://www.vistage.com/chairs/kim.chair");
  await guest.context().close();

  // A new sign-up reaches her too.
  const signer = await visitor(browser, { address: "203.0.113.31" });
  await signer.goto(at("juliet", "/events/leadership-summit"));
  await fillSignup(signer, "Eve Five", "eve@example.com");
  await signer.getByRole("button", { name: "Join the waitlist" }).click();
  await expect(signer.getByRole("heading", { level: 2, name: "You are on the waitlist" })).toBeVisible();
  await signer.context().close();
  expect((await fakeServices(page.request)).sent.filter((mail) => mail.to === "kim@e2e.test").map((mail) => mail.subject)).toContain("New event sign-up: Eve Five");

  // Another site's chair reaches none of it.
  await signIn(page, "bob@e2e.test");
  for (const path of [`${LIST}/${ids.summit}`, `/co-host/juliet/${ids.summit}`, `/preview/juliet/events/${ids.summit}`, `/co-host/juliet/${ids.summit}/sign-ups`]) {
    await expectNotFound(page, path);
  }

  // jo removes her; the door closes at once.
  await signIn(page, "jo@e2e.test");
  await open(page, `${LIST}/${ids.summit}`);
  acceptDialogs(page);
  await page.getByRole("checkbox", { name: /^Kim Chair · Chair of another group/ }).click();
  await expect(page.getByText("Removed. They can no longer open this event.")).toBeVisible();
  await expectNotFound(kim, `/co-host/juliet/${ids.summit}`);
  await kim.context().close();
});

test("a chair with no site on the platform can co-host, then leave", async ({ page, browser }) => {
  await signIn(page, "jo@e2e.test");
  await open(page, `${LIST}/${ids.breakfast}`);
  await page.getByLabel("Invite another chair to co-host").fill("lou@e2e.test");
  await page.getByRole("button", { name: "Send invite" }).click();
  await expect(page.getByText("Invite sent to lou@e2e.test.")).toBeVisible();

  const lou = await (await browser.newContext()).newPage();
  acceptDialogs(lou);
  await signIn(lou, "lou@e2e.test");
  await expect(lou).toHaveURL(/\/co-host$/);
  await lou.getByRole("button", { name: "Accept Members Breakfast" }).click();
  await expect(lou).toHaveURL(new RegExp(`/co-host/juliet/${ids.breakfast}$`));
  // No site of her own: just the event.
  expect(await sidebarLinks(lou)).toEqual(["Invitations and events", "Members Breakfast"]);
  await lou.getByRole("button", { name: "Leave this event" }).click();
  await expect(lou).toHaveURL(/\/co-host$/);
  await expect(lou.getByRole("heading", { level: 2, name: "Nothing to co-host yet" })).toBeVisible();
  await expectNotFound(lou, `/co-host/juliet/${ids.breakfast}`);
  await lou.context().close();
});

/* ------------------------------------------------------------------ the switch */

test("with Events off, every event page, screen and address is gone", async ({ page, browser }) => {
  await switchFeature(browser, "Events", "juliet", false);
  const guest = await visitor(browser);
  expect((await guest.goto(at("juliet", "/events/leadership-summit")))?.status()).toBe(404);
  // The speaker page no longer points at it.
  await guest.goto(at("juliet", "/speakers/sam-speaker"));
  await expect(guest.getByRole("link", { name: "See the event page" })).toHaveCount(0);
  await guest.context().close();
  await signIn(page, "jo@e2e.test");
  expect(await sidebarLinks(page)).not.toContain("Events");
  await expectNotFound(page, LIST);
  await expectNotFound(page, `${LIST}/${ids.summit}`);
  await expectNotFound(page, `/preview/juliet/events/${ids.summit}`);
  await switchFeature(browser, "Events", "juliet", true);
  expect((await page.goto(at("juliet", "/events/leadership-summit")))?.status()).toBe(200);
});

/* ------------------------------------------------------------------ against the drawings */

const SETUP_PARTS: DesignPart[] = [
  { name: "page title", design: "main h1", built: ".page-title", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
  { name: "page kicker", design: "main header > div > div", built: ".page-kicker", props: ["fontSize", "fontWeight", "color"] },
  { name: "preview button", design: "main header a.btn", built: ".es-head-actions .btn", props: ["minHeight", "fontSize", "fontWeight", "color", "backgroundColor", "borderTopLeftRadius", "paddingLeft"] },
  { name: "publish button", design: "main header button.btn", built: ".es-head-actions .btn-primary", props: ["backgroundColor", "color", "minHeight", "fontSize", "fontWeight", "borderTopLeftRadius"] },
  { name: "card", design: "section.card", built: "section.card", props: ["backgroundColor", "borderTopLeftRadius", "borderTopColor", "paddingTop", "paddingLeft", "boxShadow", "width"] },
  { name: "card heading", design: "section.card .h2", built: "section.card .h2", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
  { name: "help text", design: "section.card .help", built: "section.card .help", props: ["fontSize", "color", "lineHeight"] },
  { name: "field label", design: 'label[for="ev-name"]', built: 'label[for="ev-name"]', props: ["fontSize", "fontWeight", "color", "marginBottom"] },
  { name: "name field", design: "#ev-name", built: "#ev-name", props: ["minHeight", "fontSize", "color", "borderTopColor", "borderTopLeftRadius", "paddingLeft", "width"] },
  { name: "start date", design: "#ev-start", built: "#ev-start", props: ["minHeight", "width"] },
  { name: "end time", design: "#ev-t2", built: "#ev-t2", props: ["width"] },
  { name: "venue field", design: "#ev-where", built: "#ev-where", props: ["width"] },
  { name: "audience choice", design: '[aria-labelledby="w-h"] fieldset label', built: '[aria-labelledby="w-h"] .es-check', props: ["minHeight", "paddingTop", "fontSize", "lineHeight", "color", "columnGap"] },
  { name: "audience name", design: '[aria-labelledby="w-h"] fieldset label > span > span', built: '[aria-labelledby="w-h"] .es-check-name', props: ["fontWeight"] },
  { name: "audience checkbox", design: '[aria-labelledby="w-h"] input[type="checkbox"]', built: '[aria-labelledby="w-h"] input[type="checkbox"]', props: ["width", "height", "marginTop"] },
  { name: "sessions heading", design: '[aria-labelledby="se-h"] thead th', built: '[aria-labelledby="se-h"] thead th', props: ["backgroundColor", "fontSize", "fontWeight", "letterSpacing", "textTransform", "color", "paddingTop", "paddingLeft"] },
  { name: "session title", design: '[aria-labelledby="se-h"] tbody th div', built: '[aria-labelledby="se-h"] .es-row-title', props: ["fontSize", "fontWeight", "color"] },
  { name: "session day", design: '[aria-labelledby="se-h"] tbody select', built: '[aria-labelledby="se-h"] .es-cell-select', props: ["minHeight", "fontSize", "color", "borderTopColor", "borderTopLeftRadius", "paddingLeft"] },
  { name: "session cell", design: '[aria-labelledby="se-h"] tbody td div', built: '[aria-labelledby="se-h"] tbody .cell-text', props: ["fontSize", "color", "lineHeight"] },
  { name: "add a session", design: '[aria-labelledby="se-h"] > button', built: '[aria-labelledby="se-h"] > button', props: ["minHeight", "fontSize", "fontWeight", "marginTop", "borderTopColor"] },
  { name: "partners pill", design: '[aria-labelledby="pa-h"] span', built: '[aria-labelledby="pa-h"] .pill', props: ["paddingTop", "paddingLeft", "borderTopLeftRadius", "backgroundColor", "fontSize", "fontWeight", "color"] },
  { name: "partner name", design: '[aria-labelledby="pa-h"] tbody th div div:first-child', built: '[aria-labelledby="pa-h"] .es-row-title', props: ["fontSize", "fontWeight", "color"] },
  { name: "partner website", design: '[aria-labelledby="pa-h"] tbody th div div:last-child', built: ".es-partner-site", props: ["fontSize", "color"] },
  { name: "partner level", design: '[aria-labelledby="pa-h"] tbody select', built: '[aria-labelledby="pa-h"] .es-cell-select', props: ["minHeight", "fontSize", "borderTopLeftRadius"] },
  { name: "host", design: '[aria-labelledby="ho-h"] label', built: ".es-hosts .es-check", props: ["minHeight", "paddingTop", "fontSize", "lineHeight", "color", "columnGap"] },
  { name: "invite label", design: 'label[for="ho-add"]', built: 'label[for="ho-add"]', props: ["fontSize", "fontWeight", "color", "marginTop"] },
  { name: "invite field", design: "#ho-add", built: "#ho-add", props: ["minHeight", "fontSize", "borderTopColor", "borderTopLeftRadius"] },
  { name: "sign-up mode", design: '[aria-labelledby="su-h"] fieldset label', built: ".es-mode", props: ["minHeight", "paddingTop", "paddingLeft", "borderTopColor", "borderTopLeftRadius", "fontSize", "lineHeight", "color", "columnGap", "width"] },
  { name: "sign-up mode name", design: '[aria-labelledby="su-h"] fieldset label > span > span:first-child', built: ".es-mode-name", props: ["fontSize", "fontWeight", "display"] },
  { name: "sign-up mode note", design: '[aria-labelledby="su-h"] fieldset label > span > span:last-child', built: ".es-mode-note", props: ["color"] },
  { name: "limit seats", design: '[aria-labelledby="su-h"] fieldset + div > div > div:first-child', built: ".es-switch-name", props: ["fontSize", "fontWeight", "color"] },
  { name: "limit seats note", design: '[aria-labelledby="su-h"] fieldset + div > div > div:last-child', built: ".es-switch-note", props: ["fontSize", "color"] },
  { name: "seats field", design: "#su-seats", built: "#su-seats", props: ["minHeight", "width"] },
  { name: "switch target", design: ".sw", built: ".es .sw", props: ["width", "height"] },
  { name: "switch on track", design: '.sw[aria-checked="true"] > span', built: '.es .sw[aria-checked="true"] .sw-track', props: ["width", "height", "backgroundColor", "borderTopLeftRadius"] },
  { name: "switch on knob", design: '.sw[aria-checked="true"] > span > span', built: '.es .sw[aria-checked="true"] .sw-knob', props: ["left", "width", "backgroundColor"] },
  { name: "sections list", design: '[aria-labelledby="ps-h"] > div', built: ".es-sections", props: ["borderTopColor", "borderTopLeftRadius", "width", "marginTop"] },
  { name: "section row", design: '[aria-labelledby="ps-h"] > div > div', built: ".es-section", props: ["paddingTop", "paddingLeft", "paddingRight", "borderBottomColor", "backgroundColor"] },
  { name: "section name", design: '[aria-labelledby="ps-h"] > div > div > div > div:first-child', built: ".es-section-name", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
  { name: "section description", design: '[aria-labelledby="ps-h"] > div > div > div > div:last-child', built: ".es-section-desc", props: ["fontSize", "color", "lineHeight"] },
  { name: "page address label", design: 'label[for="ua-slug"]', built: 'label[for="ua-slug"]', props: ["fontSize", "fontWeight", "color", "marginTop"] },
  { name: "page address field", design: "#ua-slug", built: "#ua-slug", props: ["minHeight", "width"] },
];

const PAGE_PARTS: DesignPart[] = [
  { name: "wrap", design: ".wrap", built: ".evt-wrap", props: ["maxWidth", "paddingLeft"] },
  { name: "header", design: "header", built: ".evt-header", props: ["paddingTop", "borderBottomColor", "borderBottomWidth"] },
  { name: "site name", design: "header a span", built: ".evt-brand-name", props: ["fontSize", "fontWeight", "letterSpacing", "color"] },
  { name: "phone", design: 'header a[href^="tel:"]', built: ".evt-phone", props: ["fontSize", "fontWeight", "color", "minHeight"] },
  { name: "header button", design: "header a.btn", built: ".evt-header .evt-btn", props: ["backgroundColor", "color", "minHeight", "fontSize", "fontWeight", "borderTopLeftRadius", "paddingLeft"] },
  { name: "hero grid", design: "section.sec-meeting .wrap > .g2", built: ".evt-hero-grid", props: ["columnGap", "rowGap", "paddingTop", "paddingBottom", "gridTemplateColumns"] },
  { name: "pill", design: "section.sec-meeting .g2 > div > div:first-child", built: ".evt-pill", props: ["fontSize", "fontWeight", "letterSpacing", "textTransform", "color", "backgroundColor", "borderTopColor", "paddingLeft", "borderTopLeftRadius"] },
  { name: "event name", design: "h1", built: ".evt-h1", props: ["fontSize", "fontWeight", "lineHeight", "letterSpacing", "color", "marginTop"] },
  { name: "description", design: "h1 + p", built: ".evt-lead", props: ["fontSize", "lineHeight", "color", "marginTop"] },
  { name: "open to", design: "h1 + p + div", built: ".evt-open", props: ["marginTop"] },
  { name: "open to label", design: "h1 + p + div > div:first-child", built: ".evt-open-label", props: ["fontSize", "fontWeight", "letterSpacing", "textTransform", "color"] },
  { name: "open to chip", design: "h1 + p + div > div:last-child > span", built: ".evt-chip", props: ["paddingTop", "paddingLeft", "borderTopLeftRadius", "backgroundColor", "borderTopColor", "fontSize", "fontWeight", "color"] },
  { name: "facts", design: "h1 + p + div + .g2", built: ".evt-facts", props: ["marginTop", "columnGap", "gridTemplateColumns"] },
  { name: "fact tile", design: "h1 + p + div + .g2 > div", built: ".evt-fact", props: ["paddingTop", "paddingLeft", "borderTopColor", "borderTopLeftRadius", "backgroundColor", "columnGap", "width"] },
  { name: "fact label", design: "h1 + p + div + .g2 > div > div > div:first-child", built: ".evt-fact-label", props: ["fontSize", "fontWeight", "letterSpacing", "textTransform", "color"] },
  { name: "fact value", design: "h1 + p + div + .g2 > div:nth-child(2) > div > div:last-child", built: ".evt-fact-value", props: ["fontSize", "fontWeight", "color", "marginTop"] },
  { name: "hosted by", design: "h1 ~ div:last-child", built: ".evt-hosted", props: ["marginTop", "columnGap"] },
  { name: "hosted by label", design: "h1 ~ div:last-child > div:last-child > div:first-child", built: ".evt-hosted-label", props: ["fontSize", "fontWeight", "letterSpacing", "textTransform", "color"] },
  { name: "hosted by names", design: "h1 ~ div:last-child > div:last-child > div:nth-child(4)", built: ".evt-hosted-names", props: ["fontSize", "fontWeight", "lineHeight", "color", "marginTop"] },
  { name: "form card", design: "#signup", built: "#signup", props: ["paddingTop", "paddingLeft", "paddingBottom", "backgroundColor", "borderTopLeftRadius", "boxShadow", "width"] },
  { name: "form heading", design: "#signup h2", built: "#signup h2", props: ["fontSize", "fontWeight", "lineHeight", "color"] },
  { name: "form note", design: "#signup p", built: ".evt-form-note", props: ["fontSize", "lineHeight", "color", "marginTop"] },
  { name: "form label", design: 'label[for="e-name"]', built: 'label[for="e-name"]', props: ["fontSize", "fontWeight", "color", "marginBottom"] },
  { name: "form field", design: "#e-name", built: "#e-name", props: ["minHeight", "fontSize", "color", "borderTopColor", "borderTopLeftRadius", "paddingLeft", "width"] },
  { name: "email field", design: "#e-email", built: "#e-email", props: ["width", "minHeight"] },
  { name: "I am a", design: "#e-role", built: "#e-role", props: ["width", "minHeight", "fontSize"] },
  { name: "consent", design: "#signup label:has(input[type=checkbox])", built: ".evt-consent", props: ["fontSize", "lineHeight", "color", "columnGap"] },
  { name: "submit button", design: "#signup button.btn", built: ".evt-submit", props: ["backgroundColor", "color", "minHeight", "fontSize", "fontWeight", "borderTopLeftRadius", "width", "borderTopWidth"] },
  { name: "schedule section", design: "section:nth-of-type(3)", built: '[data-section="schedule"]', props: ["paddingTop", "paddingBottom", "backgroundColor"] },
  { name: "section bar", design: "section:nth-of-type(3) .wrap > div:first-child", built: '[data-section="schedule"] .evt-bar', props: ["width", "height", "backgroundColor"] },
  { name: "section heading", design: "section:nth-of-type(3) h2", built: '[data-section="schedule"] .evt-h2', props: ["fontSize", "fontWeight", "lineHeight", "letterSpacing", "color", "marginTop", "textAlign"] },
  { name: "schedule days", design: "section:nth-of-type(3) .g2", built: ".evt-days", props: ["marginTop", "columnGap", "gridTemplateColumns"] },
  { name: "day card", design: "section:nth-of-type(3) .g2 > div", built: ".evt-day", props: ["borderTopColor", "borderTopLeftRadius", "backgroundColor", "boxShadow", "width"] },
  { name: "day heading", design: "section:nth-of-type(3) .g2 > div > div:first-child", built: ".evt-day-head", props: ["paddingTop", "paddingLeft", "backgroundColor", "fontSize", "fontWeight", "color"] },
  { name: "session row", design: "section:nth-of-type(3) .g2 > div > div:nth-child(2)", built: ".evt-session", props: ["paddingTop", "paddingLeft", "borderBottomColor", "columnGap"] },
  { name: "session time", design: "section:nth-of-type(3) .g2 > div > div:nth-child(2) > div:first-child", built: ".evt-session-time", props: ["fontSize", "fontWeight", "color", "width"] },
  { name: "session title", design: "section:nth-of-type(3) .g2 > div > div:nth-child(2) > div:last-child > div:first-child", built: ".evt-session-title", props: ["fontSize", "lineHeight", "fontWeight", "color"] },
  { name: "session speaker", design: "section:nth-of-type(3) .g2 > div > div:nth-child(2) > div:last-child > div:last-child", built: ".evt-session-who", props: ["fontSize", "lineHeight", "color"] },
  { name: "speakers section", design: "section:nth-of-type(4)", built: '[data-section="speakers"]', props: ["paddingTop", "paddingBottom", "backgroundColor"] },
  { name: "speaker card", design: "section:nth-of-type(4) .g3 > div", built: ".evt-speaker", props: ["paddingTop", "paddingLeft", "backgroundColor", "borderTopColor", "borderTopLeftRadius", "boxShadow", "width"] },
  { name: "speaker photo", design: "section:nth-of-type(4) .g3 > div > div:first-child", built: ".evt-speaker-photo", props: ["width", "height", "borderTopColor", "borderTopWidth", "borderTopLeftRadius"] },
  { name: "speaker name", design: "section:nth-of-type(4) h3", built: ".evt-speaker h3", props: ["fontSize", "fontWeight", "color", "marginTop"] },
  { name: "speaker role", design: "section:nth-of-type(4) h3 + div", built: ".evt-speaker-role", props: ["fontSize", "color", "marginTop"] },
  { name: "speaker text", design: "section:nth-of-type(4) .g3 p", built: ".evt-speaker p", props: ["fontSize", "lineHeight", "color", "marginTop"] },
  { name: "meet the speaker", design: 'section:nth-of-type(4) a[href="SpeakerPage.dc.html"]', built: ".evt-speaker-link", props: ["fontSize", "fontWeight", "minHeight", "marginTop", "color"] },
  { name: "footer", design: "footer", built: ".evt-foot", props: ["backgroundColor", "color", "fontSize", "lineHeight", "paddingTop", "paddingBottom", "textAlign"] },
  { name: "footer link", design: "footer a", built: ".evt-foot a", props: ["color"] },
];

const PARTNER_PARTS: DesignPart[] = [
  { name: "partners section", design: "section:nth-of-type(5)", built: '[data-section="partners"]', props: ["paddingTop", "paddingBottom", "backgroundColor"] },
  { name: "presenting card", design: "section:nth-of-type(5) .wrap > div:nth-child(3)", built: ".evt-presenting", props: ["marginTop", "paddingTop", "paddingLeft", "backgroundColor", "borderTopLeftRadius", "boxShadow", "columnGap", "width"] },
  { name: "presenting label", design: "section:nth-of-type(5) .wrap > div:nth-child(3) > div:last-child > div", built: ".evt-presenting-label", props: ["fontSize", "fontWeight", "letterSpacing", "textTransform", "color"] },
  { name: "presenting name", design: "section:nth-of-type(5) .wrap > div:nth-child(3) h3", built: ".evt-presenting h3", props: ["fontSize", "fontWeight", "color", "marginTop"] },
  { name: "presenting text", design: "section:nth-of-type(5) .wrap > div:nth-child(3) p", built: ".evt-presenting p", props: ["fontSize", "lineHeight", "color", "marginTop"] },
  { name: "visit link", design: "section:nth-of-type(5) .wrap > div:nth-child(3) a", built: ".evt-presenting-link", props: ["fontSize", "fontWeight", "minHeight", "marginTop", "columnGap"] },
  { name: "supporting label", design: "section:nth-of-type(5) .wrap > div:nth-child(4)", built: ".evt-supporting-label", props: ["marginTop", "fontSize", "fontWeight", "letterSpacing", "textTransform", "color", "textAlign"] },
  { name: "supporting card", design: "section:nth-of-type(5) .g3 > div", built: ".evt-supporter", props: ["paddingTop", "paddingLeft", "backgroundColor", "borderTopLeftRadius", "rowGap", "width"] },
  { name: "supporting link", design: "section:nth-of-type(5) .g3 a", built: ".evt-supporter a", props: ["fontSize", "fontWeight", "minHeight"] },
];

test.describe("matches the design", () => {
  test("EventSetup.dc.html: the event form, with partners on", async ({ page, browser }) => {
    await switchFeature(browser, "Event partners and sponsors", "juliet", true);
    await signIn(page, "jo@e2e.test");
    await open(page, `${LIST}/${ids.summit}`);
    await expectAccessible(page);
    await expectToMatchDesign(page, browser, "EventSetup.dc.html", SETUP_PARTS);
  });

  test("EventPage.dc.html: the public page before the event, with partners", async ({ browser }) => {
    const guest = await visitor(browser);
    await guest.goto(at("juliet", "/events/leadership-summit"));
    await expect(guest.locator(".evt-hosted-names")).toHaveText("Jo Chair & Jay Cochair, Vistage Co-Chairs");
    await expectToMatchDesign(guest, browser, "EventPage.dc.html", [...PAGE_PARTS, ...PARTNER_PARTS], "h1");
    await guest.context().close();
    await switchFeature(browser, "Event partners and sponsors", "juliet", false);
  });
});
