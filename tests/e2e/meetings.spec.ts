import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_ENV, E2E_PORT } from "../../playwright.config";
import { answered, e2eDb, expectAccessible, expectNotFound, expectToMatchDesign, fakeServices, monthSlug, open, sidebarLinks, signIn, type DesignPart } from "./helpers";

/**
 * Group meeting pages, end to end: the list and the new/edit form in the
 * dashboard, the private preview, and the public page at /meetings/<page
 * name> with its guest request form.
 *
 * Most of it happens on "foxtrot": chair fay, co-chair finn, assistant
 * flo, with both chairs shown on a Modern front page. "golf" has one
 * chair on a Midnight front page and "hotel" one chair on the Classic
 * one. Runs in order; each test builds on the one before, and the last
 * state is what the board and phone tests see.
 */
test.describe.configure({ mode: "serial" });

const LIST = "/dashboard/foxtrot/meetings";
const NEW = `${LIST}/new`;
const at = (slug: string, pathname = "/") => `http://${slug}.localhost:${E2E_PORT}${pathname}`;

/** A date some days from now, as the date field takes it, and as the page prints it. */
const dateIn = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const printed = (date: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(new Date(`${date}T00:00:00Z`));
const MEETING_DATE = dateIn(21);

/** A visitor: a fresh browser with nobody signed in, at their own address so the form limit counts them alone. */
async function visitor(browser: Browser, options: { width?: number; address?: string; scripts?: boolean } = {}) {
  const context = await browser.newContext({
    viewport: { width: options.width ?? 1440, height: 900 },
    javaScriptEnabled: options.scripts ?? true,
    extraHTTPHeaders: options.address ? { "x-forwarded-for": options.address } : undefined,
  });
  return context.newPage();
}

const type = (page: Page, name: string) => page.getByRole("group", { name: "Meeting type" }).getByRole("button", { name: new RegExp(`^${name}`) });
const section = (page: Page, name: string) => page.getByRole("switch", { name: `Show ${name}`, exact: true });
const state = (page: Page) => page.getByTestId("meeting-state");

async function setSection(page: Page, name: string, on: boolean) {
  const control = section(page, name);
  if ((await control.getAttribute("aria-checked")) !== String(on)) await control.click();
  await expect(control).toHaveAttribute("aria-checked", String(on));
}

async function saveDraft(page: Page) {
  await answered(page, () => page.getByRole("button", { name: "Save draft" }).click());
  await expect(page.getByRole("status").filter({ hasText: "Draft saved. Visitors see your changes once you publish." })).toBeVisible();
  await expect(page.locator(".ms")).toHaveAttribute("data-dirty", "false");
}

/**
 * Publishes and waits for the server's answer. Publishing twice shows the
 * same message twice, so the message alone would let a test move on, and
 * close the page, before the second publish was stored.
 */
async function publish(page: Page) {
  await answered(page, () => page.getByRole("button", { name: "Publish page" }).click());
  await expect(page.getByRole("status").filter({ hasText: "Published. This is now what visitors see." })).toBeVisible();
  await expect(page.locator(".ms")).toHaveAttribute("data-status", "published");
  await expect(page.locator(".ms")).toHaveAttribute("data-dirty", "false");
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

/**
 * The foxtrot page the guest request tests send to. Run in order, the tests
 * before them make it through the screen; run on its own, a test makes it
 * here, as those tests leave it: Fay and the assistant Flo under "Send
 * requests to", and every question asked.
 */
async function ensureGuestDay(browser: Browser) {
  const db = e2eDb();
  const found = await db.query(`select 1 from meeting_pages m join sites s on s.id = m.site_id where s.slug = 'foxtrot' and m.slug = 'ce-guest-day'`);
  if (found.rowCount) return;
  // Each person signs in once, which makes them a member of the site.
  const someone = await (await browser.newContext()).newPage();
  for (const email of ["fay@e2e.test", "finn@e2e.test", "flo@e2e.test"]) await signIn(someone, email);
  await someone.context().close();
  const member = async (email: string) =>
    (
      await db.query(
        `select m.id, m.site_id from site_members m join users u on u.id = m.user_id join sites s on s.id = m.site_id where s.slug = 'foxtrot' and u.email = $1`,
        [email],
      )
    ).rows[0] as { id: string; site_id: string };
  const fay = await member("fay@e2e.test");
  const flo = await member("flo@e2e.test");
  const doc = {
    programId: "ce",
    slug: "ce-guest-day",
    headline: "Join us as a guest at our spring Chief Executive meeting",
    lead: "",
    who: "",
    format: "",
    date: MEETING_DATE,
    startTime: "08:00",
    endTime: "16:00",
    attend: "in_person",
    where: "100 Peachtree St, Atlanta, GA",
    guestSeats: 4,
    sections: { location: true, about: true, agenda: true, speaker: true, program: true, chair: true },
    agenda: [],
    sendTo: [fay.id, flo.id],
    ask: { phone: true, company: true, title: true, employees: true, revenue: true, message: true },
  };
  await db.query(`insert into meeting_pages (site_id, program_id, slug, status, draft, published, published_at) values ($1, 'ce', 'ce-guest-day', 'published', $2, $2, now())`, [
    fay.site_id,
    JSON.stringify(doc),
  ]);
}

/** Fills the guest request form with a whole, good request. */
async function fillRequest(page: Page, name: string, email = "guest@example.com") {
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Mobile phone").fill("(404) 555-0100");
  await page.getByLabel("Company").fill("Guest Co");
  await page.getByLabel("Title").fill("Chief Executive");
  await page.getByLabel("Number of employees").selectOption("11 to 50");
  await page.getByLabel("Annual revenue").selectOption("$5M to $20M");
  await page.getByLabel(/Anything we should know/).fill("I run a 40-person firm.");
  await page.getByLabel("I agree to be contacted about this meeting.").check();
}

/* ------------------------------------------------------------------ who may open it */

test("Group meeting pages is for the people who may edit this site's meeting pages", async ({ page, browser }) => {
  // Each person signs in once, which makes them a member of the site.
  for (const email of ["fay@e2e.test", "finn@e2e.test", "flo@e2e.test"]) await signIn(page, email);

  // An assistant starts with this screen and the board, and lands here.
  await expect(page).toHaveURL(/\/dashboard\/foxtrot\/meetings$/);
  expect(await sidebarLinks(page)).toEqual(["Group meeting pages", "Guests & leads"]);
  await expect(page.getByRole("heading", { level: 1, name: "Group meeting pages" })).toBeVisible();
  await expect(page.getByText("No meeting pages yet. Choose New group meeting page to make your first one.")).toBeVisible();
  await open(page, NEW);
  await expect(page.getByRole("heading", { level: 1, name: "New group meeting page" })).toBeVisible();

  // Another site's chair.
  await signIn(page, "bob@e2e.test");
  await expectNotFound(page, LIST);
  await expectNotFound(page, NEW);

  // Signed out: sent to sign in.
  await page.context().clearCookies();
  await page.goto(LIST);
  await expect(page).toHaveURL(/\/sign-in/);

  // The dashboard does not exist on a site's own address.
  const guest = await visitor(browser);
  expect((await guest.goto(at("foxtrot", LIST)))?.status()).toBe(404);
  await guest.context().close();

  // The chair takes the screen away from the assistant, who then has no way in; and gives it back.
  await signIn(page, "fay@e2e.test");
  await open(page, "/dashboard/foxtrot/team");
  const grant = page.getByRole("switch", { name: /^Group meeting pages for / });
  await expect(grant).toBeChecked();
  await grant.click();
  await expect(grant).not.toBeChecked();
  await expect(grant).not.toHaveAttribute("data-busy", "true");

  const assistant = await (await browser.newContext()).newPage();
  await signIn(assistant, "flo@e2e.test");
  expect(await sidebarLinks(assistant)).toEqual(["Guests & leads"]);
  await expectNotFound(assistant, LIST);
  await expectNotFound(assistant, NEW);

  await grant.click();
  await expect(grant).toBeChecked();
  await expect(grant).not.toHaveAttribute("data-busy", "true");
  await open(assistant, LIST);
  await expect(assistant.getByRole("heading", { level: 1, name: "Group meeting pages" })).toBeVisible();
  await assistant.context().close();
});

/* ------------------------------------------------------------------ the form, as drawn */

test("the new page form holds everything drawn, in every state", async ({ page }) => {
  await signIn(page, "fay@e2e.test");
  await open(page, NEW);

  await expect(page.locator(".page-kicker")).toHaveText("Group meeting pages");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText([
    "1. Choose the meeting type",
    "2. Meeting details",
    "3. Page sections",
    "4. Wording and agenda",
    "Added automatically",
    "Guest requests",
    "Page address",
    "Program PDFs",
  ]);
  await expect(page.getByText("The type decides which program content, Explore link and PDF are added to the page.")).toBeVisible();
  await expect(page.getByText("These appear at the top of the page. You can change them any time.")).toBeVisible();
  await expect(page.getByText("Turn sections on or off. Every section can be edited after the page is created.")).toBeVisible();

  // 1. The eight types, the first chosen.
  const types = page.getByRole("group", { name: "Meeting type" }).getByRole("button");
  await expect(types.locator(".ms-type-name")).toHaveText([
    "Chief Executive",
    "Small Business",
    "Trusted Advisor",
    "Key Executive",
    "Advancing Leader",
    "Emerging Leader",
    "Vistage Inside",
    "Custom event",
  ]);
  await expect(types.locator(".ms-type-label")).toHaveText([
    "For CEOs, presidents and founders",
    "For small business owners",
    "For professional service providers",
    "For senior executives and successor candidates",
    "For VPs, directors and department heads",
    "For rising managers and high-potential contributors",
    "For organizations seeking a customized experience",
    "Event",
  ]);
  await expect(type(page, "Chief Executive")).toHaveAttribute("aria-pressed", "true");

  // 2. The headline is filled in from the type; the page name follows the type and the date until one is typed.
  await expect(page.getByLabel("Page headline")).toHaveValue("Join us as a guest at our next Chief Executive group meeting");
  await expect(page.getByLabel("How guests attend").locator("option")).toHaveText(["In person", "Zoom", "In person and Zoom"]);
  await expect(page.locator("#u-slug")).toHaveValue("chief-executive");
  await expect(page.locator('label[for="u-slug"]')).toHaveText("foxtrot.localhost/meetings/");
  await expect(page.getByText("Times are in Eastern Time.")).toBeVisible();

  // 3. The sections: details always on, Location off, the rest showing.
  await expect(page.locator(".ms-section-name")).toHaveText([
    "Meeting details and guest request form",
    "Location",
    "What to expect",
    "Agenda",
    "Meet the speaker",
    "About the program",
    "Chair profiles",
  ]);
  await expect(page.locator(".ms-section-desc")).toHaveText([
    "Title, date, time and the form guests fill in",
    "Off by default. Guests get the location once their seat is confirmed",
    "Who the meeting is for and how the group works",
    "The schedule for the day",
    "A short introduction that links to the speaker page you attach under Speakers",
    "Program summary with the Explore link and PDF download",
    "Photo and short bio of the chair, or of both co-chairs",
  ]);
  await expect(page.locator(".ms-section-status")).toHaveText(["Always on", "Hidden", "Showing", "Showing", "Showing", "Showing", "Showing"]);
  await expect(page.locator(".ms-sections").getByRole("switch")).toHaveCount(6);
  await section(page, "Location").click();
  await expect(page.locator(".ms-section-status").nth(1)).toHaveText("Showing");
  await section(page, "Location").click();
  await expect(page.locator(".ms-section-status").nth(1)).toHaveText("Hidden");

  // Added automatically, for a program.
  const added = page.locator(".ms-auto");
  await expect(added.locator("dt")).toHaveText(["Program", "Who it is for", "How the group works", "Explore link", "Program overview PDF"]);
  await expect(added.locator("dd").first()).toHaveText("Chief Executive Program");
  await expect(added.getByRole("link")).toHaveAttribute("href", "https://vistage.com/membership/programs/chief-executive-program/");

  // The wording follows the type until the chair changes it.
  await expect(page.getByLabel("Who it is for")).toHaveValue("CEOs, presidents and founders of companies with $5M or more in annual revenue.");
  await type(page, "Small Business").click();
  await expect(page.getByLabel("Page headline")).toHaveValue("Join us as a guest at our next Small Business group meeting");
  await expect(page.getByLabel("Who it is for")).toHaveValue("Owners of businesses with $1M to $4M in annual revenue.");
  await expect(added.locator("dd").first()).toHaveText("Small Business Program");
  await expect(page.locator("#u-slug")).toHaveValue("small-business");
  await page.getByLabel("Who it is for").fill("Owners I have met in person.");
  await type(page, "Trusted Advisor").click();
  await expect(page.getByLabel("Who it is for")).toHaveValue("Owners I have met in person.");
  await expect(page.getByLabel("How the group works", { exact: true })).toHaveValue("Members meet for 12 half-day peer advisory meetings a year.");
  // The guest form follows the type: a Trusted Advisor page asks for a firm and a profession, not size.
  const asked = page.getByRole("group", { name: "Ask guests for" });
  await expect(asked.getByLabel("Firm", { exact: true })).toBeChecked();
  await expect(asked.getByLabel("Profession", { exact: true })).toBeChecked();
  await expect(asked.getByLabel("Number of employees")).not.toBeChecked();
  await expect(asked.getByLabel("Annual revenue")).not.toBeChecked();
  await expect(page.getByText("Profession offers the professions on your Trusted Advisors page, and Other.")).toBeVisible();

  // A custom event: no program content, and About the program is not used.
  await type(page, "Custom event").click();
  // Its form is the drawn one: annual revenue is ticked, but a custom event does not ask for it.
  await expect(asked.getByLabel("Annual revenue")).toBeChecked();
  await expect(page.getByText("Annual revenue is not asked on custom events, so it is left off this one.")).toBeVisible();
  await expect(added).toContainText(
    "A custom event starts with the meeting details, agenda and guest request form only. No program content, Explore link or PDF is added. Write your own description on the page.",
  );
  await expect(added.locator("dl")).toHaveCount(0);
  await expect(page.locator(".ms-section-status").nth(5)).toHaveText("Not used for custom events");
  await expect(section(page, "About the program")).toHaveCount(0);
  await expect(page.locator(".ms-sections").getByRole("switch")).toHaveCount(5);
  await expect(page.getByLabel("Page headline")).toHaveValue("Join us at our next event");
  await expect(page.getByLabel("Opening lines under the headline")).toHaveAttribute("placeholder", "One or two sentences on what this event is and why someone should come.");
  await type(page, "Chief Executive").click();
  await expect(section(page, "About the program")).toHaveAttribute("aria-checked", "true");

  // Guest requests: both chairs ticked, and the assistant who gets the board's new-person email (named, as on the
  // board, by her email until she has a name); name and email always asked.
  const sendTo = page.getByRole("group", { name: "Send requests to" });
  await expect(sendTo.locator("label")).toHaveText(["Fay Chair · Chair", "Finn Cochair · Co-chair", "flo@e2e.test · Assistant"]);
  await expect(sendTo.getByRole("checkbox")).toHaveCount(3);
  for (const box of await sendTo.getByRole("checkbox").all()) await expect(box).toBeChecked();
  // The screen says what the form will tell guests: the chairs ticked, never the assistant.
  await expect(
    page.getByText("The form tells guests their request goes to Fay Chair and Finn Cochair. flo@e2e.test gets the email too, and is not named on the page."),
  ).toBeVisible();
  await expect(page.getByText("Everyone checked gets the email and can RSVP the guest. Add or remove people in Team & access.")).toBeVisible();
  const ask = page.getByRole("group", { name: "Ask guests for" });
  // As drawn, with the fields added since before the message. Those start off on a Chief Executive page.
  await expect(ask.locator("label")).toHaveText([
    "Full name",
    "Email",
    "Mobile phone",
    "Company",
    "Title",
    "Number of employees",
    "Annual revenue",
    "Profession",
    "Industries served",
    "Their ideal client",
    "Who referred them",
    "A short message",
  ]);
  for (const name of ["Profession", "Industries served", "Their ideal client", "Who referred them"]) await expect(ask.getByLabel(name)).not.toBeChecked();
  await expect(ask.getByLabel("Full name")).toBeDisabled();
  await expect(ask.getByLabel("Email")).toBeDisabled();
  await expect(ask.getByLabel("Mobile phone")).toBeEnabled();

  // Program PDFs: one row per program, none uploaded yet.
  await expect(page.locator(".ms-pdfs thead th")).toHaveText(["Program", "File", "Status"]);
  await expect(page.locator(".ms-pdfs tbody .row-title")).toHaveText([
    "Chief Executive Program",
    "Small Business Program",
    "Trusted Advisor Program",
    "Key Executive Program",
    "Advancing Leader Program",
    "Emerging Leader Program",
    "Vistage Inside Program",
  ]);
  await expect(page.getByRole("button", { name: "Replace a PDF" })).toBeVisible();
});

/* ------------------------------------------------------------------ a program page: draft, preview, publish */

test("a Chief Executive page is a private draft until it is published", async ({ page, browser }) => {
  await signIn(page, "fay@e2e.test");
  await open(page, NEW);

  // Nothing can be saved without a headline and a page name.
  await page.getByLabel("Page headline").fill("");
  await page.locator("#u-slug").fill("Spring Day!");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Nothing was saved yet. Check the fields marked below." })).toBeVisible();
  await expect(page.getByText("Enter a page headline.")).toBeVisible();
  await expect(page.getByText("Use lowercase letters, numbers and hyphens only, starting and ending with a letter or number.")).toBeVisible();

  await page.getByLabel("Page headline").fill("Join us as a guest at our spring Chief Executive meeting");
  await page.locator("#u-slug").fill("spring-guest-day");
  await page.getByLabel("Start time").fill("08:00");
  await page.getByLabel("End time").fill("16:00");
  await page.getByLabel("Venue address or Zoom link").fill("100 Peachtree St, Atlanta, GA");
  await page.getByLabel("Guest seats").fill("4");
  await page.getByLabel("Agenda line 2", { exact: true }).fill("Speaker workshop: pricing with confidence");
  await page.getByLabel("Agenda line 2 time").fill("09:30");
  await saveDraft(page);
  await expect(state(page)).toContainText("Draft");
  await expect(state(page)).toContainText("Visitors cannot see this page until you publish it.");
  await expect(page).toHaveURL(/\/dashboard\/foxtrot\/meetings\/[0-9a-f-]{36}$/);
  const editUrl = new URL(page.url()).pathname;
  const id = editUrl.split("/").pop()!;

  // A draft is "not found" for visitors.
  const guest = await visitor(browser);
  expect((await guest.goto(at("foxtrot", "/meetings/spring-guest-day")))?.status()).toBe(404);

  // It cannot be published without a date: a meeting page always shows its date.
  await page.getByRole("button", { name: "Publish page" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Not published yet. Check the fields marked below." })).toBeVisible();
  await expect(page.getByText("Choose the meeting's date. A meeting page always shows its date.")).toBeVisible();
  await expect(page.getByLabel("Date")).toHaveAttribute("aria-invalid", "true");
  expect((await guest.goto(at("foxtrot", "/meetings/spring-guest-day")))?.status()).toBe(404);

  // The preview shows the draft, on the app's own address, to the people who may edit it.
  await page.getByLabel("Date").fill(MEETING_DATE);
  await page.getByRole("button", { name: "Preview page" }).click();
  await expect(page).toHaveURL(new RegExp(`/preview/foxtrot/meetings/${id}$`));
  await expect(page.getByText("Preview of your draft.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Join us as a guest at our spring Chief Executive meeting");
  await expect(page.locator('[data-fact="date"] .mtg-fact-value')).toHaveText(printed(MEETING_DATE));
  await expect(page.getByText("This is a preview. Guests can send the form once the page is published.")).toBeVisible();
  await expectAccessible(page);
  expect((await guest.goto(at("foxtrot", "/meetings/spring-guest-day")))?.status()).toBe(404);
  // The preview is not for visitors, nor for another site's chair.
  expect((await guest.goto(at("foxtrot", `/preview/foxtrot/meetings/${id}`)))?.status()).toBe(404);
  const other = await (await browser.newContext()).newPage();
  await signIn(other, "bob@e2e.test");
  await expectNotFound(other, `/preview/foxtrot/meetings/${id}`);
  await expectNotFound(other, editUrl);
  await expectNotFound(other, `/dashboard/bravo/meetings/${id}`);
  await expectNotFound(other, `/preview/bravo/meetings/${id}`);
  await other.context().close();

  await page.getByRole("link", { name: "Back to the meeting page settings" }).click();
  await expect(page).toHaveURL(new RegExp(`${editUrl}$`));
  await expect(page.getByLabel("Date")).toHaveValue(MEETING_DATE);
  await page.waitForLoadState("networkidle");
  await publish(page);
  await expect(state(page)).toContainText("Published");
  await expect(state(page).getByRole("link")).toHaveAttribute("href", at("foxtrot", "/meetings/spring-guest-day"));

  // What visitors see.
  await guest.goto(at("foxtrot", "/meetings/spring-guest-day"));
  await expect(guest).toHaveTitle("Join us as a guest at our spring Chief Executive meeting | Foxtrot CEO Group");
  await expect(guest.locator(".mtg-brand-name")).toHaveText("Foxtrot CEO Group");
  await expect(guest.locator(".mtg-phone")).toHaveAttribute("href", "tel:+15550106000");
  await expect(guest.locator(".mtg-header").getByRole("link", { name: "Request a seat" })).toHaveAttribute("href", "#rsvp");
  await expect(guest.locator(".mtg-pill")).toHaveText("Chief Executive · Guest invitation");
  await expect(guest.getByRole("heading", { level: 1 })).toHaveText("Join us as a guest at our spring Chief Executive meeting");
  await expect(guest.locator(".mtg-lead")).toHaveText(
    "Spend a day with a confidential group of CEOs, presidents and founders from non-competing companies, and see how they work through real decisions together.",
  );
  await expect(guest.locator(".mtg-fact-label")).toHaveText(["Date", "Time", "Location", "Guest seats"]);
  await expect(guest.locator('[data-fact="date"] .mtg-fact-value')).toHaveText(printed(MEETING_DATE));
  await expect(guest.locator('[data-fact="time"] .mtg-fact-value')).toHaveText(/^8:00 AM to 4:00 PM E[SD]T$/);
  // Location is off: the venue stays private.
  await expect(guest.locator('[data-fact="location"] .mtg-fact-value')).toHaveText("Shared once your seat is confirmed");
  await expect(guest.locator("body")).not.toContainText("Peachtree");
  await expect(guest.locator('[data-fact="seats"] .mtg-fact-value')).toHaveText("4");
  // Two chairs host it.
  await expect(guest.locator(".mtg-hosted-label")).toHaveText("Hosted by");
  await expect(guest.locator(".mtg-hosted-names")).toHaveText("Fay Chair & Finn Cochair, Vistage Co-Chairs");
  await expect(guest.locator(".mtg-form-card h2")).toHaveText("Request a guest seat");
  await expect(guest.locator(".mtg-form-intro")).toHaveText("Tell us a little about you. Your request goes to Fay Chair and Finn Cochair, who will confirm your seat.");

  await expect(guest.getByRole("heading", { level: 2 })).toHaveText(["Request a guest seat", "What to expect", "Agenda", "About the Vistage Chief Executive Program"]);
  await expect(guest.locator(".mtg-card h3")).toHaveText(["Who it's for", "How the group works", "Your hosts"]);
  await expect(guest.locator(".mtg-card p")).toHaveText([
    "CEOs, presidents and founders of companies with $5M or more in annual revenue.",
    "Members meet for 12 full-day peer advisory meetings a year, with one-to-one coaching from the Chair.",
    "Fay Chair and Finn Cochair, Vistage Co-Chairs, facilitate the meeting and will be your points of contact before and after.",
  ]);
  // The agenda: the first line takes the start time and the last the end time; a line with its own time keeps it.
  await expect(guest.locator(".mtg-agenda li")).toHaveText([
    "8:00 AMWelcome and introductions",
    "9:30 AMSpeaker workshop: pricing with confidence",
    "Issue processing with the group",
    "4:00 PMWrap-up and next steps",
  ]);
  const program = guest.locator('[data-section="program"]');
  await expect(program.locator(".mtg-program-label")).toHaveText("For CEOs, presidents and founders");
  await expect(program.locator("p")).toHaveText(
    "A confidential group of peers from non-competing companies, guided by an experienced business leader, built to help CEOs make better decisions.",
  );
  await expect(program.getByRole("link", { name: "Explore the Chief Executive Program" })).toHaveAttribute(
    "href",
    "https://vistage.com/membership/programs/chief-executive-program/",
  );
  // No speaker is attached yet: the section is not drawn at all.
  await expect(guest.locator('[data-section="speaker"]')).toHaveCount(0);
  await expect(guest.locator(".mtg-foot a")).toHaveText(["Contact Us", "Terms of Service", "Privacy Policy"]);
  await expect(guest.locator(".mtg-foot")).toContainText(`© ${new Date().getFullYear()} Foxtrot CEO Group`);
  await expectAccessible(guest);

  // The list shows it, published.
  await open(page, LIST);
  const row = page.getByRole("row", { name: /Join us as a guest at our spring Chief Executive meeting/ });
  await expect(row).toContainText("Chief Executive");
  await expect(row).toContainText("Published");
  await expect(row.getByRole("link", { name: /foxtrot\.localhost\/meetings\/spring-guest-day/ })).toHaveAttribute("href", at("foxtrot", "/meetings/spring-guest-day"));
  await guest.context().close();
});

test("changes reach visitors only when the page is published again", async ({ page, browser }) => {
  await signIn(page, "fay@e2e.test");
  await open(page, LIST);
  await page.getByRole("link", { name: "Edit Join us as a guest at our spring Chief Executive meeting" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Edit group meeting page" })).toBeVisible();
  await page.waitForLoadState("networkidle");

  // Location on, the co-chair unticked, revenue no longer asked, a new page name.
  await setSection(page, "Location", true);
  await page.getByRole("group", { name: "Send requests to" }).getByLabel(/Finn Cochair/).uncheck();
  await page.getByRole("group", { name: "Ask guests for" }).getByLabel("Title").uncheck();
  await page.locator("#u-slug").fill("ce-guest-day");
  await expect(
    page.getByText(
      "Links you have already shared to foxtrot.localhost/meetings/spring-guest-day will change when you publish. Visitors who use the old address are sent to the new one.",
    ),
  ).toBeVisible();
  await saveDraft(page);
  await expect(state(page)).toContainText("You have changes visitors cannot see yet. Publish the page to show them.");

  const guest = await visitor(browser);
  await guest.goto(at("foxtrot", "/meetings/spring-guest-day"));
  await expect(guest.locator('[data-fact="location"] .mtg-fact-value')).toHaveText("Shared once your seat is confirmed");
  await expect(guest.getByLabel("Title")).toBeVisible();
  expect((await guest.goto(at("foxtrot", "/meetings/ce-guest-day")))?.status()).toBe(404);
  await open(page, LIST);
  await expect(page.getByRole("row", { name: /spring Chief Executive meeting/ })).toContainText("Changes not published");

  await page.getByRole("link", { name: "Edit Join us as a guest at our spring Chief Executive meeting" }).click();
  await page.waitForLoadState("networkidle");
  await publish(page);
  await expect(state(page).getByRole("link")).toHaveAttribute("href", at("foxtrot", "/meetings/ce-guest-day"));

  // Now the venue shows, the form no longer asks for a title, and the old address leads to the new one.
  await guest.goto(at("foxtrot", "/meetings/ce-guest-day"));
  await expect(guest.locator('[data-fact="location"] .mtg-fact-value')).toHaveText("100 Peachtree St, Atlanta, GA");
  await expect(guest.getByLabel("Title")).toHaveCount(0);
  await expect(guest.getByLabel("Company")).toBeVisible();
  // Finn was unticked under "Send requests to", so the form no longer names him.
  await expect(guest.locator(".mtg-form-intro")).toHaveText("Tell us a little about you. Your request goes to Fay Chair, who will confirm your seat.");
  // Asked for through the Cloudflare Worker, as a chair's own domain is.
  const moved = await guest.request.get(`http://localhost:${E2E_PORT}/meetings/spring-guest-day?from=email`, {
    headers: { "x-site-host": "foxtrot.localhost", "x-edge-secret": E2E_ENV.EDGE_SHARED_SECRET },
    maxRedirects: 0,
  });
  expect(moved.status()).toBe(301);
  expect(moved.headers().location).toBe("https://foxtrot.localhost/meetings/ce-guest-day?from=email");
  await guest.goto(at("foxtrot", "/meetings/spring-guest-day"));
  await expect(guest).toHaveURL(at("foxtrot", "/meetings/ce-guest-day"));
  await expect(guest.getByLabel("Company")).toBeVisible();
  await guest.context().close();

  // Title is asked again for the tests that follow.
  await page.getByRole("group", { name: "Ask guests for" }).getByLabel("Title").check();
  await publish(page);
});

test("a chair can replace a program PDF for their own site, and the page then offers it", async ({ page, browser }) => {
  await signIn(page, "fay@e2e.test");
  await open(page, LIST);
  await page.getByRole("link", { name: "Edit Join us as a guest at our spring Chief Executive meeting" }).click();
  await page.waitForLoadState("networkidle");
  const row = page.locator(".ms-pdfs tbody tr").filter({ hasText: "Chief Executive Program" });
  // A program nobody has given an overview is marked, and its pages carry no download button.
  const missing = page.locator(".ms-pdfs tbody tr").filter({ hasText: "Key Executive Program" });
  await expect(missing).toContainText("None yet");
  await expect(missing).toContainText("Missing");
  await expect(row).not.toContainText("Yours");

  await page.getByRole("button", { name: "Replace a PDF" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Replace a PDF" })).toBeVisible();
  await expectAccessible(page);
  await dialog.getByLabel("Program").selectOption({ label: "Chief Executive Program" });

  // Nothing chosen, then not a PDF: refused.
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Choose a PDF to upload, or paste a link to one.");
  await dialog.getByLabel("PDF file").setInputFiles({ name: "notes.pdf", mimeType: "application/pdf", buffer: Buffer.from("this is not a pdf") });
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("That file does not look like a PDF.");

  await dialog.getByLabel("PDF file").setInputFiles({
    name: "Foxtrot-CE-Overview.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(2048, 0x20)]),
  });
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(row).toContainText("Foxtrot-CE-Overview.pdf");
  await expect(row).toContainText("Yours");
  await expect(row).toContainText("Ready");
  await expect(page.locator(".ms-auto dd").last()).toHaveText("Foxtrot-CE-Overview.pdf");

  // The published page now has the download button, and the file is served.
  const guest = await visitor(browser);
  await guest.goto(at("foxtrot", "/meetings/ce-guest-day"));
  const download = guest.getByRole("link", { name: "Download the program overview (PDF)" });
  const href = await download.getAttribute("href");
  expect(href).toMatch(/^\/files\/[0-9a-f-]{36}\/Foxtrot-CE-Overview\.pdf$/);
  // Files answer on every address; this asks on the app's own.
  const served = await guest.request.get(href!);
  expect(served.status()).toBe(200);
  expect(served.headers()["content-type"]).toBe("application/pdf");

  // Another site still has no overview for that program.
  const other = await (await browser.newContext()).newPage();
  await signIn(other, "hal@e2e.test");
  await open(other, "/dashboard/hotel/meetings/new");
  const elsewhere = other.locator(".ms-pdfs tbody tr").filter({ hasText: "Chief Executive Program" });
  await expect(elsewhere).not.toContainText("Foxtrot-CE-Overview.pdf");
  await expect(elsewhere).not.toContainText("Yours");
  await other.context().close();

  // A link works too, and the standard file can be taken back.
  await page.getByRole("button", { name: "Replace a PDF" }).click();
  await dialog.getByLabel("Program").selectOption({ label: "Small Business Program" });
  await dialog.getByLabel("Or a link to the PDF").fill("https://drive.google.com/file/d/example/view");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  const linked = page.locator(".ms-pdfs tbody tr").filter({ hasText: "Small Business Program" });
  await expect(linked.getByRole("link", { name: /Linked file/ })).toBeVisible();
  await page.getByRole("button", { name: "Replace a PDF" }).click();
  await dialog.getByLabel("Program").selectOption({ label: "Small Business Program" });
  await dialog.getByRole("button", { name: "Use the standard file again" }).click();
  await expect(dialog).toBeHidden();
  await expect(linked).toContainText("None yet");
  await guest.context().close();
});

/* ------------------------------------------------------------------ a custom event, one chair */

test("a custom event has no program content, and one chair hosts it", async ({ page, browser }) => {
  await signIn(page, "hal@e2e.test");
  await open(page, "/dashboard/hotel/meetings/new");
  await type(page, "Custom event").click();
  await page.getByLabel("Page headline").fill("Join us for a leadership breakfast");
  await page.getByLabel("Opening lines under the headline").fill("A morning with owners of local companies.");
  await page.getByLabel("Who it is for").fill("Owners and presidents of local companies.");
  await page.getByLabel("Date").fill(dateIn(14));
  await page.getByLabel("Start time").fill("07:30");
  await page.getByLabel("How guests attend").selectOption("Zoom");
  await page.getByLabel("Venue address or Zoom link").fill("https://zoom.us/j/1234567890");
  await setSection(page, "Location", true);
  await expect(page.locator("#u-slug")).toHaveValue(`custom-event-${monthSlug(dateIn(14))}`);
  await page.locator("#u-slug").fill("leadership-breakfast");
  await publish(page);
  await expect(page).toHaveURL(/\/dashboard\/hotel\/meetings\/[0-9a-f-]{36}$/);

  const guest = await visitor(browser);
  await guest.goto(at("hotel", "/meetings/leadership-breakfast"));
  await expect(guest.locator(".mtg-pill")).toHaveText("Event invitation");
  await expect(guest.getByRole("heading", { level: 1 })).toHaveText("Join us for a leadership breakfast");
  await expect(guest.locator(".mtg-lead")).toHaveText("A morning with owners of local companies.");
  // No end time: the start alone. No seats given: no seats shown.
  await expect(guest.locator(".mtg-fact-label")).toHaveText(["Date", "Time", "Location"]);
  await expect(guest.locator('[data-fact="time"] .mtg-fact-value')).toHaveText(/^7:30 AM E[SD]T$/);
  // Location is on, and a web address is a link.
  await expect(guest.locator('[data-fact="location"] .mtg-fact-value a')).toHaveAttribute("href", "https://zoom.us/j/1234567890");
  // One chair.
  await expect(guest.locator(".mtg-hosted-names")).toHaveText("Hal Chair, Vistage Chair");
  await expect(guest.locator(".mtg-form-intro")).toHaveText("Tell us a little about you. Your request goes to Hal Chair, who will confirm your seat.");
  // No program section, and a custom event never asks for annual revenue.
  await expect(guest.getByRole("heading", { level: 2 })).toHaveText(["Request a guest seat", "What to expect", "Agenda"]);
  await expect(guest.locator('[data-section="program"]')).toHaveCount(0);
  await expect(guest.getByLabel("Annual revenue")).toHaveCount(0);
  await expect(guest.getByLabel("Number of employees")).toBeVisible();
  // "How the group works" was left empty, so its card is left out.
  await expect(guest.locator(".mtg-card h3")).toHaveText(["Who it's for", "Your host"]);
  await expect(guest.locator(".mtg-card p").last()).toHaveText("Hal Chair, Vistage Chair, facilitates the meeting and will be your point of contact before and after.");
  await expectAccessible(guest);
  await guest.context().close();
});

test("a new page's address follows its group, type and month until the chair types one, and never names a group internally", async ({ page }) => {
  await signIn(page, "hal@e2e.test");
  const db = e2eDb();
  const when = dateIn(45);

  // Trusted Advisor first, saved as a draft with the address it was given.
  await open(page, "/dashboard/hotel/meetings/new");
  await type(page, "Trusted Advisor").click();
  await page.getByLabel("Date").fill(when);
  await expect(page.locator("#u-slug")).toHaveValue(`trusted-advisor-${monthSlug(when)}`);
  await saveDraft(page);
  await expect(page).toHaveURL(/\/dashboard\/hotel\/meetings\/[0-9a-f-]{36}$/);

  // Back on the page later, the chair switches to Chief Executive: the address follows.
  await page.reload();
  await page.waitForLoadState("networkidle");
  await type(page, "Chief Executive").click();
  await expect(page.locator("#u-slug")).toHaveValue(`chief-executive-${monthSlug(when)}`);
  await saveDraft(page);
  const id = page.url().split("/").pop()!;
  expect((await db.query(`select slug, draft->>'programId' as type from meeting_pages where id = $1`, [id])).rows).toEqual([
    { slug: `chief-executive-${monthSlug(when)}`, type: "ce" },
  ]);

  // A group of the type gives the page its public name.
  const hal = (
    await db.query(`select m.id, m.site_id from site_members m join users u on u.id = m.user_id join sites s on s.id = m.site_id where s.slug = 'hotel' and u.email = 'hal@e2e.test'`)
  ).rows[0];
  // Its Vistage number is the group's private name; the page name takes only the name visitors see.
  const group = (
    await db.query(`insert into groups (site_id, internal_name, public_name, program_id, sort) values ($1, 'CE 4321', 'Hotel CEO Peer Group', 'ce', 0) returning id`, [hal.site_id])
  ).rows[0].id as string;
  await db.query(`insert into group_chairs (site_id, group_id, member_id) values ($1, $2, $3)`, [hal.site_id, group, hal.id]);
  try {
    await page.reload();
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Date").fill(dateIn(46));
    // The group's internal number is left out.
    await expect(page.locator("#u-slug")).toHaveValue(`hotel-ceo-peer-group-${monthSlug(dateIn(46))}`);

    // Typed by the chair: it stays, whatever else changes. An internal group name is pointed out and refused.
    await page.locator("#u-slug").fill("ce-4321-guest-day");
    await expect(page.locator("#u-slug-warning")).toHaveText(
      'Leave out "ce-4321". It looks like an internal Vistage group name or number, and everyone who sees the link can read it.',
    );
    await expect(page.locator("#u-slug")).toHaveAttribute("aria-describedby", "u-slug-warning");
    await type(page, "Small Business").click();
    await expect(page.locator("#u-slug")).toHaveValue("ce-4321-guest-day");
    await answered(page, () => page.getByRole("button", { name: "Save draft" }).click());
    await expect(page.locator("#u-slug-error")).toContainText("internal Vistage group name or number");
    await expect(page.locator("#u-slug-warning")).toHaveCount(0);
  } finally {
    await db.query(`delete from groups where id = $1`, [group]);
    await db.query(`delete from meeting_pages where id = $1`, [id]);
  }
});

test("a Trusted Advisor page asks for a firm, a profession and the industries served, and the board and email show them", async ({ page, browser, request }) => {
  await signIn(page, "hal@e2e.test");
  await open(page, "/dashboard/hotel/meetings/new");
  await type(page, "Trusted Advisor").click();
  // The Trusted Advisor form, as the super admin set it: no size, a firm, a profession and the industries served.
  const ask = page.getByRole("group", { name: "Ask guests for" });
  await expect(ask.getByLabel("Number of employees")).not.toBeChecked();
  await expect(ask.getByLabel("Annual revenue")).not.toBeChecked();
  for (const name of ["Firm", "Title or role", "Profession", "Industries served", "Their ideal client", "Who referred them", "A short message"]) {
    await expect(ask.getByLabel(name, { exact: true })).toBeChecked();
  }
  await page.getByLabel("Date").fill(dateIn(16));
  await page.locator("#u-slug").fill("advisors-day");
  await expectAccessible(page);
  await publish(page);

  const guest = await visitor(browser, { address: "203.0.113.31" });
  await guest.goto(at("hotel", "/meetings/advisors-day"));
  await guest.waitForLoadState("networkidle");
  await expect(guest.getByLabel("Number of employees")).toHaveCount(0);
  await expect(guest.getByLabel("Annual revenue")).toHaveCount(0);
  await expect(guest.getByLabel("Company")).toHaveCount(0);
  const industries = guest.getByRole("group", { name: "Industries you serve" });
  await expect(industries.getByRole("checkbox")).toHaveCount(18);
  // "Other" opens its own box.
  await expect(guest.getByLabel("Your profession")).toBeHidden();
  await guest.getByRole("button", { name: "Request my seat" }).click();
  await expect(guest.getByText("Enter your firm.")).toBeVisible();
  await expect(guest.getByText("Choose your profession.", { exact: true })).toBeVisible();
  await expect(guest.getByText("Choose at least one industry you serve.")).toBeVisible();
  await expectAccessible(guest);

  await guest.getByLabel("Full name").fill("Tara Advisor");
  await guest.getByLabel("Email").fill("tara@ledger.example");
  await guest.getByLabel("Mobile phone").fill("(404) 555-0123");
  await guest.getByLabel("Firm").fill("Ledger and Co");
  await guest.getByLabel("Title or role").fill("Managing partner");
  await guest.getByLabel("Profession", { exact: true }).selectOption({ label: "Other" });
  await expect(guest.getByLabel("Your profession")).toBeVisible();
  await guest.getByLabel("Your profession").fill("Wealth planning");
  await industries.getByLabel("Manufacturing").check();
  await industries.getByLabel("Construction").check();
  await guest.getByLabel("Your ideal client").fill("Family-owned manufacturers");
  await guest.getByLabel("Who referred you").fill("Sam Member");
  await guest.getByLabel("I agree to be contacted about this meeting.").check();
  await expectAccessible(guest);
  const before = (await fakeServices(request)).sent.length;
  await guest.getByRole("button", { name: "Request my seat" }).click();
  await expect(guest.getByRole("heading", { level: 2, name: "Request received" })).toBeVisible();
  await guest.context().close();

  const [mail] = (await fakeServices(request)).sent.slice(before);
  expect(mail.subject).toBe("New guest request: Tara Advisor");
  expect(mail.text).toContain("Firm: Ledger and Co");
  expect(mail.text).toContain("Profession: Wealth planning");
  expect(mail.text).toContain("Industries served: Construction and Manufacturing");
  expect(mail.text).toContain("Referred by: Sam Member");

  await open(page, "/dashboard/hotel/leads");
  const card = page.locator(".gl-card").filter({ hasText: "Tara Advisor" });
  await expect(card.locator(".gl-company")).toHaveText("Ledger and Co");
  await expect(card.locator(".gl-size")).toHaveText(["Wealth planning", "Serves Construction and Manufacturing"]);
  await page.getByLabel("Profession", { exact: true }).selectOption("Wealth planning");
  await expect(page.locator(".gl-card")).toHaveCount(1);
  await card.getByRole("link", { name: "Open Tara Advisor" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.locator(".gl-facts").first().locator("dt")).toHaveText([
    "Email",
    "Mobile phone",
    "Firm",
    "Title or role",
    "Profession",
    "Industries served",
    "Their ideal client",
    "Who referred them",
  ]);
  await expectAccessible(page);
});

/* ------------------------------------------------------------------ the guest request */

test("a visitor asks for a seat: the request lands on the board and the chairs named on the page are emailed", async ({ page, browser, request }) => {
  await ensureGuestDay(browser);
  const guest = await visitor(browser, { address: "203.0.113.21" });
  await guest.goto(at("foxtrot", "/meetings/ce-guest-day"));
  await guest.waitForLoadState("networkidle");
  const before = (await fakeServices(request)).sent.length;

  // The server checks everything; what was typed is kept.
  await guest.getByLabel("Full name").fill("Greta Guest");
  await guest.getByLabel("Email").fill("greta@");
  await guest.getByRole("button", { name: "Request my seat" }).click();
  await expect(guest.locator('p[role="alert"]')).toHaveText("Your request was not sent yet. Check the fields marked below.");
  await expect(guest.getByText("Enter an email address, such as name@company.com.")).toBeVisible();
  await expect(guest.getByText("Enter your mobile phone number.")).toBeVisible();
  await expect(guest.getByText("Choose the number of employees.")).toBeVisible();
  await expect(guest.getByText("Tick the box to agree to be contacted. We cannot take your request without it.")).toBeVisible();
  await expect(guest.getByLabel("Full name")).toHaveValue("Greta Guest");
  await expect(guest.getByLabel("Email")).toHaveAttribute("aria-invalid", "true");
  await expectAccessible(guest);

  await fillRequest(guest, "Greta Guest", "greta@example.com");
  await guest.getByRole("button", { name: "Request my seat" }).click();
  await expect(guest.getByRole("heading", { level: 2, name: "Request received" })).toBeVisible();
  // Finn is not ticked on this page, so the form does not name him.
  await expect(guest.locator(".mtg-thanks p")).toHaveText("Thank you. Fay Chair will be in touch to set up a short conversation before the meeting.");
  await expectAccessible(guest);
  await guest.getByRole("link", { name: "Send another request" }).click();
  await expect(guest.getByRole("heading", { level: 2, name: "Request a guest seat" })).toBeVisible();
  await expect(guest.getByLabel("Full name")).toHaveValue("");

  // Fay and the assistant Flo are ticked under "Send requests to" on this page, so Finn gets nothing.
  const sent = (await fakeServices(request)).sent.slice(before);
  expect(sent.map((mail) => [mail.to, mail.from, mail.subject]).sort()).toEqual([
    ["fay@e2e.test", "noreply@localhost", "New guest request: Greta Guest"],
    ["flo@e2e.test", "noreply@localhost", "New guest request: Greta Guest"],
    // Greta is told her request arrived, by the chair the form named. An assistant is never named to her.
    ["greta@example.com", "noreply@localhost", "We have your request for a guest seat"],
  ]);
  const thanks = sent.find((mail) => mail.to === "greta@example.com")!;
  expect(thanks.text).toContain("Fay Chair will be in touch to confirm your seat.");
  expect(thanks.text).not.toContain("Flo");

  // On the board: a guest, in the first stage, from this kind of page.
  await signIn(page, "fay@e2e.test");
  await open(page, "/dashboard/foxtrot/leads");
  const first = page.locator(".gl-col").first();
  await expect(first.locator("h2")).toHaveText("New request");
  const card = first.locator(".gl-card").filter({ hasText: "Greta Guest" });
  await expect(card.locator(".gl-kind")).toHaveText("Guest");
  await expect(card.locator(".gl-company")).toHaveText("Guest Co");
  await expect(card.locator(".gl-source")).toHaveText("Group meeting page · Chief Executive");
  await expect(card.locator(".gl-size")).toHaveText("11 to 50 employees · $5M to $20M");
  await guest.context().close();
});

test("the guest request form works with scripts switched off", async ({ page, browser }) => {
  await ensureGuestDay(browser);
  const guest = await visitor(browser, { address: "203.0.113.22", scripts: false });
  await guest.goto(at("foxtrot", "/meetings/ce-guest-day"));

  // A mistake comes back with what was typed still in place.
  await guest.getByLabel("Full name").fill("Nora Noscript");
  await guest.getByLabel("Email").fill("nora@example.com");
  await guest.getByLabel("Company").fill("Plain HTML Ltd");
  await guest.getByRole("button", { name: "Request my seat" }).click();
  await expect(guest.locator('p[role="alert"]')).toHaveText("Your request was not sent yet. Check the fields marked below.");
  await expect(guest.getByText("Enter your mobile phone number.")).toBeVisible();
  await expect(guest.getByLabel("Full name")).toHaveValue("Nora Noscript");
  await expect(guest.getByLabel("Company")).toHaveValue("Plain HTML Ltd");

  await fillRequest(guest, "Nora Noscript", "nora@example.com");
  await guest.getByRole("button", { name: "Request my seat" }).click();
  await expect(guest.getByRole("heading", { level: 2, name: "Request received" })).toBeVisible();
  await guest.getByRole("link", { name: "Send another request" }).click();
  await expect(guest.getByRole("heading", { level: 2, name: "Request a guest seat" })).toBeVisible();
  await guest.context().close();

  await signIn(page, "fay@e2e.test");
  await open(page, "/dashboard/foxtrot/leads");
  await expect(page.locator(".gl-col").first().locator(".gl-card").filter({ hasText: "Nora Noscript" })).toBeVisible();
});

test("a robot that fills in the hidden field gets nowhere, and one address can only send so many", async ({ page, browser, request }) => {
  await ensureGuestDay(browser);
  const before = (await fakeServices(request)).sent.length;
  const robot = await visitor(browser, { address: "203.0.113.23" });
  await robot.goto(at("foxtrot", "/meetings/ce-guest-day"));
  await robot.waitForLoadState("networkidle");
  // A person never sees this field, and the Tab key never stops on it.
  await expect(robot.locator("#g-website")).not.toBeInViewport();
  await expect(robot.locator("#g-website")).toHaveAttribute("tabindex", "-1");
  await fillRequest(robot, "Robbie Robot", "robot@example.com");
  await robot.locator("#g-website").evaluate((field: HTMLInputElement) => (field.value = "https://spam.example"));
  await robot.getByRole("button", { name: "Request my seat" }).click();
  // It is told the same as a person, and nothing happens.
  await expect(robot.getByRole("heading", { level: 2, name: "Request received" })).toBeVisible();
  expect((await fakeServices(request)).sent.length).toBe(before);

  // Five good requests from one address go through; the sixth is asked to wait.
  const eager = await visitor(browser, { address: "203.0.113.24" });
  for (let sent = 1; sent <= 6; sent += 1) {
    await eager.goto(at("hotel", "/meetings/leadership-breakfast"));
    await eager.waitForLoadState("networkidle");
    await eager.getByLabel("Full name").fill(`Eager Visitor ${sent}`);
    await eager.getByLabel("Email").fill("eager@example.com");
    await eager.getByLabel("Mobile phone").fill("(404) 555-0100");
    await eager.getByLabel("Company").fill("Eager Co");
    await eager.getByLabel("Title").fill("Owner");
    await eager.getByLabel("Number of employees").selectOption("1 to 10");
    await eager.getByLabel("I agree to be contacted about this meeting.").check();
    await eager.getByRole("button", { name: "Request my seat" }).click();
    if (sent <= 5) await expect(eager.getByRole("heading", { level: 2, name: "Request received" })).toBeVisible();
  }
  await expect(eager.locator('p[role="alert"]')).toHaveText("Too many requests came from your connection in a short time. Wait a few minutes, then try again.");
  await expect(eager.getByLabel("Full name")).toHaveValue("Eager Visitor 6");
  // Someone at another address is not held back.
  const other = await visitor(browser, { address: "203.0.113.25" });
  await other.goto(at("hotel", "/meetings/leadership-breakfast"));
  await other.waitForLoadState("networkidle");
  await other.getByLabel("Full name").fill("Patient Visitor");
  await other.getByLabel("Email").fill("patient@example.com");
  await other.getByLabel("Mobile phone").fill("(404) 555-0100");
  await other.getByLabel("Company").fill("Patient Co");
  await other.getByLabel("Title").fill("Owner");
  await other.getByLabel("Number of employees").selectOption("1 to 10");
  await other.getByLabel("I agree to be contacted about this meeting.").check();
  await other.getByRole("button", { name: "Request my seat" }).click();
  await expect(other.getByRole("heading", { level: 2, name: "Request received" })).toBeVisible();

  await signIn(page, "fay@e2e.test");
  await open(page, "/dashboard/foxtrot/leads");
  await expect(page.locator(".gl-card").filter({ hasText: "Robbie Robot" })).toHaveCount(0);
  await signIn(page, "hal@e2e.test");
  await open(page, "/dashboard/hotel/leads");
  await expect(page.locator(".gl-card").filter({ hasText: "Eager Visitor" })).toHaveCount(5);
  await expect(page.locator(".gl-card").filter({ hasText: "Patient Visitor" })).toHaveCount(1);
  for (const context of [robot, eager, other]) await context.context().close();
});

/* ------------------------------------------------------------------ past meetings, the chair page, the switch */

test("a page whose date has passed stays up without its form", async ({ page, browser }) => {
  await signIn(page, "fay@e2e.test");
  await open(page, NEW);
  await type(page, "Key Executive").click();
  await page.getByLabel("Date").fill(dateIn(-3));
  await page.locator("#u-slug").fill("key-executive-last-week");
  await publish(page);

  const guest = await visitor(browser);
  const response = await guest.goto(at("foxtrot", "/meetings/key-executive-last-week"));
  expect(response?.status()).toBe(200);
  await expect(guest.getByRole("heading", { level: 1 })).toHaveText("Join us as a guest at our next Key Executive group meeting");
  await expect(guest.locator('[data-fact="date"] .mtg-fact-value')).toHaveText(printed(dateIn(-3)));
  await expect(guest.getByRole("heading", { level: 2, name: "This meeting has taken place" })).toBeVisible();
  await expect(guest.getByText("Guest requests for this meeting are closed. To hear about the next one, book a CEO interview.")).toBeVisible();
  await expect(guest.getByRole("button", { name: "Request my seat" })).toHaveCount(0);
  await expect(guest.getByRole("link", { name: "Request a seat" })).toHaveCount(0);
  await expect(guest.locator("#rsvp").getByRole("link", { name: "Book a CEO Interview" })).toHaveAttribute("href", "/interview?from=meeting");
  // Nobody has given the Key Executive program an overview, so there is no download button.
  await expect(guest.getByRole("link", { name: "Explore the Key Executive Program" })).toBeVisible();
  await expect(guest.getByRole("link", { name: /Download the program overview/ })).toHaveCount(0);
  await expect(guest.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex");
  await expectAccessible(guest);
  await guest.context().close();
});

test("the chair page links a group, and See my next meeting, to the next published meeting of that program", async ({ page, browser }) => {
  await signIn(page, "fay@e2e.test");
  await open(page, "/dashboard/foxtrot/chair-page");
  for (const group of [
    { name: "CEO Group 12", type: "Chief Executive" },
    { name: "Key Leaders 3", type: "Key Executive" },
    { name: "Owners Table", type: "Small Business" },
  ]) {
    await page.getByRole("button", { name: "Add a group" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Group name").fill(group.name);
    await dialog.getByLabel("Type", { exact: true }).selectOption({ label: group.type });
    await dialog.getByRole("button", { name: "Add group" }).click();
    await expect(dialog).toBeHidden();
  }
  await page.getByRole("combobox", { name: "Main button" }).selectOption({ label: "See my next meeting" });
  // There is a meeting to send people to, so the note about falling back is not shown.
  await expect(page.getByText("Until you have a meeting page to send people to, the button books a CEO interview.")).toHaveCount(0);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved. Your chair page is live." })).toBeVisible();

  const guest = await visitor(browser);
  await guest.goto(at("foxtrot", "/chair/fay-chair"));
  const cards = guest.locator(".chp-group");
  // Visitors read each group by its type until it has a public name: never the Vistage name.
  await expect(cards.locator("h3")).toHaveText(["Chief Executive group", "Key Executive group", "Small Business group"]);
  // The Chief Executive group has a meeting coming up. The Key Executive one has only a past meeting, and Small Business none.
  await expect(cards.nth(0).getByRole("link", { name: "See the next meeting" })).toHaveAttribute("href", "/meetings/ce-guest-day");
  await expect(cards.nth(1).getByRole("link")).toHaveCount(0);
  await expect(cards.nth(2).getByRole("link")).toHaveCount(0);
  await expect(guest.locator(".chp-buttons").getByRole("link", { name: "See my next meeting" })).toHaveAttribute("href", "/meetings/ce-guest-day");
  await guest.locator(".chp-buttons").getByRole("link", { name: "See my next meeting" }).click();
  await expect(guest).toHaveURL(at("foxtrot", "/meetings/ce-guest-day"));
  // "Your hosts" on the meeting page leads back to the chair's own page.
  await expect(guest.locator('[data-card="host"] a.chair-link')).toHaveText(["Fay Chair"]);
  await expect(guest.locator('[data-card="host"] a.chair-link')).toHaveAttribute("href", "/chair/fay-chair");
  await expect(guest.locator(".mtg-hosted-names a.chair-link")).toHaveAttribute("href", "/chair/fay-chair");
  await guest.context().close();
});

test("with Group meeting pages switched off there is no screen, no page and no link", async ({ page, browser }) => {
  await switchFeature(browser, "Group meeting pages", "foxtrot", false);

  await signIn(page, "fay@e2e.test");
  expect(await sidebarLinks(page)).not.toContain("Group meeting pages");
  await expectNotFound(page, LIST);
  await expectNotFound(page, NEW);
  const guest = await visitor(browser);
  expect((await guest.goto(at("foxtrot", "/meetings/ce-guest-day")))?.status()).toBe(404);
  // The chair page no longer links to a meeting: the button books a CEO interview again.
  await guest.goto(at("foxtrot", "/chair/fay-chair"));
  await expect(guest.locator(".chp-group").getByRole("link")).toHaveCount(0);
  await expect(guest.locator(".chp-buttons").getByRole("link", { name: "Book a CEO interview" })).toBeVisible();

  await switchFeature(browser, "Group meeting pages", "foxtrot", true);
  expect((await guest.goto(at("foxtrot", "/meetings/ce-guest-day")))?.status()).toBe(200);
  await open(page, LIST);
  await expect(page.getByRole("heading", { level: 1, name: "Group meeting pages" })).toBeVisible();
  await guest.context().close();
});

/* ------------------------------------------------------------------ the list, the time zone, Midnight */

test("the list takes a page down and removes one, and the time zone names the times", async ({ page, browser }) => {
  await signIn(page, "gus@e2e.test");
  await open(page, "/dashboard/golf/meetings/new");
  await type(page, "Small Business").click();
  await page.getByLabel("Date").fill("2027-07-15");
  await page.getByLabel("Start time").fill("09:00");
  await page.getByLabel("End time").fill("12:30");
  await page.getByLabel("Guest seats").fill("3");
  await page.locator("#u-slug").fill("owners-morning");
  await publish(page);

  // One chair, on a Midnight site: the page wears the dark set.
  const guest = await visitor(browser);
  await guest.goto(at("golf", "/meetings/owners-morning"));
  await expect(guest.locator(".mtg")).toHaveAttribute("data-template", "midnight");
  await expect(guest.locator('[data-fact="time"] .mtg-fact-value')).toHaveText("9:00 AM to 12:30 PM EDT");
  await expect(guest.locator(".mtg-hosted-names")).toHaveText("Gus Chair, Vistage Chair");
  // Small Business asks for annual revenue.
  await expect(guest.getByLabel("Annual revenue")).toBeVisible();
  await expectAccessible(guest);

  // The site moves to Central Time: the same clock times, named for the new zone.
  await open(page, "/dashboard/golf/meetings");
  await expectAccessible(page);
  await expect(page.getByLabel("Your time zone")).toHaveValue("America/New_York");
  await page.getByLabel("Your time zone").selectOption({ label: "Central Time" });
  await page.getByRole("button", { name: "Save time zone" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved. Meeting times are now shown in this time zone." })).toBeVisible();
  await guest.reload();
  await expect(guest.locator('[data-fact="time"] .mtg-fact-value')).toHaveText("9:00 AM to 12:30 PM CDT");
  await open(page, "/dashboard/golf/meetings/new");
  await expect(page.getByText("Times are in Central Time.")).toBeVisible();

  // Sections switched off are left off the page: What to expect, Agenda, About the program and the hosts.
  await open(page, "/dashboard/golf/meetings");
  await page.getByRole("row", { name: /Small Business group meeting/ }).getByRole("link", { name: /^Edit / }).click();
  await page.waitForLoadState("networkidle");
  for (const name of ["What to expect", "Agenda", "About the program", "Chair profiles"]) await setSection(page, name, false);
  await publish(page);
  await guest.reload();
  await expect(guest.getByRole("heading", { level: 2 })).toHaveText(["Request a guest seat"]);
  await expect(guest.locator(".mtg-hosted")).toHaveCount(0);
  await expect(guest.locator('[data-section="about"], [data-section="agenda"], [data-section="program"]')).toHaveCount(0);
  // The date and the form are always there.
  await expect(guest.locator('[data-fact="date"] .mtg-fact-value')).toHaveText("Thursday, July 15, 2027");
  await expect(guest.getByRole("button", { name: "Request my seat" })).toBeVisible();
  await expectAccessible(guest);
  for (const name of ["What to expect", "Agenda", "About the program", "Chair profiles"]) await setSection(page, name, true);
  await publish(page);

  // Taken down: a draft again, and "not found" for visitors.
  await open(page, "/dashboard/golf/meetings");
  const row = page.getByRole("row", { name: /Small Business group meeting/ });
  await expect(row).toContainText("Jul 15, 2027");
  await row.getByRole("button", { name: /^Take down / }).click();
  await expect(page.getByRole("status").filter({ hasText: "Taken down. Visitors can no longer open the page. Your draft is kept." })).toBeVisible();
  await expect(row).toContainText("Draft");
  expect((await guest.goto(at("golf", "/meetings/owners-morning")))?.status()).toBe(404);

  // Published again for the tests that follow, then a second page is made and removed.
  await row.getByRole("link", { name: /^Edit / }).click();
  await page.waitForLoadState("networkidle");
  await publish(page);
  await open(page, "/dashboard/golf/meetings/new");
  await page.locator("#u-slug").fill("to-be-removed");
  await saveDraft(page);
  await open(page, "/dashboard/golf/meetings");
  await expect(page.locator(".ml-table tbody tr")).toHaveCount(2);
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("row", { name: /Chief Executive group meeting/ }).getByRole("button", { name: /^Remove / }).click();
  await expect(page.getByRole("status").filter({ hasText: "Removed." })).toBeVisible();
  await expect(page.locator(".ml-table tbody tr")).toHaveCount(1);
  await guest.context().close();
});

/* ------------------------------------------------------------------ against the drawings */

const SETUP_PARTS: DesignPart[] = [
  { name: "page title", design: "main h1", built: ".page-title", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
  { name: "page kicker", design: "main header > div > div", built: ".page-kicker", props: ["fontSize", "fontWeight", "color"] },
  { name: "preview button", design: "main header a.btn", built: ".ms-head-actions .btn", props: ["minHeight", "fontSize", "fontWeight", "color", "backgroundColor", "borderTopLeftRadius", "paddingLeft"] },
  { name: "publish button", design: "main header button.btn", built: ".ms-head-actions .btn-primary", props: ["backgroundColor", "color", "minHeight", "fontSize", "fontWeight", "borderTopLeftRadius"] },
  { name: "card", design: "section.card", built: "section.card", props: ["backgroundColor", "borderTopLeftRadius", "borderTopColor", "paddingTop", "paddingLeft", "boxShadow", "width"] },
  { name: "card heading", design: "section.card .h2", built: "section.card .h2", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
  { name: "help text", design: "section.card .help", built: "section.card .help", props: ["fontSize", "color", "lineHeight"] },
  { name: "chosen type", design: 'button[aria-pressed="true"]', built: '.ms-type[aria-pressed="true"]', props: ["backgroundColor", "borderTopColor", "borderTopWidth", "borderTopLeftRadius", "minHeight", "paddingTop", "paddingLeft", "width"] },
  { name: "other type", design: 'button[aria-pressed="false"]', built: '.ms-type[aria-pressed="false"]', props: ["backgroundColor", "borderTopColor", "borderTopWidth", "minHeight", "width"] },
  { name: "type name", design: 'button[aria-pressed="true"] > span', built: ".ms-type-name", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
  { name: "type label", design: 'button[aria-pressed="true"] > span + span', built: ".ms-type-label", props: ["fontSize", "color", "lineHeight", "marginTop"] },
  { name: "field label", design: 'label[for="m-title"]', built: 'label[for="m-title"]', props: ["fontSize", "fontWeight", "color", "marginBottom"] },
  { name: "headline field", design: "#m-title", built: "#m-title", props: ["minHeight", "fontSize", "color", "borderTopColor", "borderTopLeftRadius", "paddingLeft", "width"] },
  { name: "date field", design: "#m-date", built: "#m-date", props: ["minHeight", "width"] },
  { name: "venue field", design: "#m-where", built: "#m-where", props: ["width"] },
  { name: "sections list", design: '[aria-labelledby="s-h"] > div', built: ".ms-sections", props: ["borderTopColor", "borderTopLeftRadius", "width"] },
  { name: "section row", design: '[aria-labelledby="s-h"] > div > div', built: ".ms-section", props: ["paddingTop", "paddingLeft", "paddingRight", "borderBottomColor", "backgroundColor"] },
  { name: "section name", design: '[aria-labelledby="s-h"] > div > div > div > div:first-child', built: ".ms-section-name", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
  { name: "section description", design: '[aria-labelledby="s-h"] > div > div > div > div:last-child', built: ".ms-section-desc", props: ["fontSize", "color", "lineHeight"] },
  { name: "section status", design: '[aria-labelledby="s-h"] > div > div > span', built: ".ms-section-status", props: ["fontSize", "fontWeight", "color"] },
  { name: "switch target", design: ".sw", built: ".ms-sections .sw", props: ["width", "height"] },
  { name: "switch off track", design: '.sw[aria-checked="false"] > span', built: '.ms-sections .sw[aria-checked="false"] .sw-track', props: ["width", "height", "backgroundColor", "borderTopLeftRadius"] },
  { name: "switch on track", design: '.sw[aria-checked="true"] > span', built: '.ms-sections .sw[aria-checked="true"] .sw-track', props: ["backgroundColor"] },
  { name: "switch on knob", design: '.sw[aria-checked="true"] > span > span', built: '.ms-sections .sw[aria-checked="true"] .sw-knob', props: ["left", "width", "backgroundColor"] },
  { name: "added automatically card", design: '[aria-labelledby="a-h"]', built: ".ms-auto", props: ["borderTopColor", "borderTopWidth", "width"] },
  { name: "program name", design: '[aria-labelledby="a-h"] dd', built: ".ms-auto-name", props: ["fontSize", "fontWeight", "color"] },
  { name: "who it is for", design: '[aria-labelledby="a-h"] div:nth-child(2) dd', built: ".ms-auto-list div:nth-child(2) dd", props: ["fontSize", "color", "lineHeight"] },
  { name: "send requests to", design: '[aria-labelledby="g-h"] fieldset label', built: ".ms-check", props: ["minHeight", "fontSize", "color", "columnGap"] },
  { name: "send requests name", design: '[aria-labelledby="g-h"] fieldset label span span', built: ".ms-check-name", props: ["fontWeight"] },
  { name: "checkbox", design: '[aria-labelledby="g-h"] input[type="checkbox"]', built: '.ms-check input[type="checkbox"]', props: ["width", "height", "marginLeft"] },
  { name: "ask guests for", design: '[aria-labelledby="g-h"] fieldset div label', built: ".ms-ask .ms-check", props: ["minHeight", "fontSize", "color"] },
  { name: "page address label", design: 'label[for="u-slug"]', built: 'label[for="u-slug"]', props: ["fontSize", "fontWeight", "color", "marginTop"] },
  { name: "page address field", design: "#u-slug", built: "#u-slug", props: ["minHeight", "width"] },
  { name: "PDF table heading", design: ".t thead th", built: ".ms-pdfs thead th", props: ["backgroundColor", "fontSize", "fontWeight", "letterSpacing", "textTransform", "color", "paddingTop", "paddingLeft"] },
  { name: "PDF program", design: ".t tbody th div", built: ".ms-pdfs .row-title", props: ["fontSize", "fontWeight", "color"] },
  { name: "PDF file", design: ".t tbody td div", built: ".ms-pdf-file", props: ["fontSize", "color", "wordBreak"] },
  { name: "replace button", design: '[aria-labelledby="p-h"] > button', built: '[aria-labelledby="p-h"] > button', props: ["minHeight", "fontSize", "fontWeight", "marginTop", "borderTopColor"] },
];

const PAGE_PARTS: DesignPart[] = [
  { name: "wrap", design: ".wrap", built: ".mtg-wrap", props: ["maxWidth", "paddingLeft"] },
  { name: "header", design: "header", built: ".mtg-header", props: ["paddingTop", "borderBottomColor", "borderBottomWidth"] },
  { name: "site name", design: "header a span", built: ".mtg-brand-name", props: ["fontSize", "fontWeight", "letterSpacing", "color"] },
  { name: "phone", design: 'header a[href^="tel:"]', built: ".mtg-phone", props: ["fontSize", "fontWeight", "color", "minHeight"] },
  { name: "header button", design: 'header a[href="#rsvp"]', built: '.mtg-header a[href="#rsvp"]', props: ["backgroundColor", "color", "minHeight", "fontSize", "fontWeight", "borderTopLeftRadius", "paddingLeft"] },
  { name: "hero grid", design: "section.sec-meeting .wrap > .g2", built: ".mtg-hero-grid", props: ["columnGap", "rowGap", "paddingTop", "paddingBottom", "gridTemplateColumns"] },
  { name: "pill", design: "section.sec-meeting .g2 > div > div:first-child", built: ".mtg-pill", props: ["fontSize", "fontWeight", "letterSpacing", "textTransform", "color", "backgroundColor", "borderTopColor", "paddingLeft", "borderTopLeftRadius"] },
  { name: "headline", design: "h1", built: ".mtg-h1", props: ["fontSize", "fontWeight", "lineHeight", "letterSpacing", "color", "marginTop"] },
  { name: "lead", design: "h1 + p", built: ".mtg-lead", props: ["fontSize", "lineHeight", "color", "marginTop"] },
  { name: "fact tile", design: "h1 ~ .g2 > div", built: ".mtg-fact", props: ["paddingTop", "paddingLeft", "borderTopColor", "borderTopLeftRadius", "backgroundColor", "columnGap", "width"] },
  { name: "fact label", design: "h1 ~ .g2 > div > div > div:first-child", built: ".mtg-fact-label", props: ["fontSize", "fontWeight", "letterSpacing", "textTransform", "color"] },
  { name: "fact value", design: "h1 ~ .g2 > div > div > div:last-child", built: ".mtg-fact-value", props: ["fontSize", "fontWeight", "color", "marginTop"] },
  { name: "hosted by label", design: "h1 ~ div:last-child > div:last-child > div:first-child", built: ".mtg-hosted-label", props: ["fontSize", "fontWeight", "letterSpacing", "textTransform", "color"] },
  { name: "hosted by names", design: "h1 ~ div:last-child > div:last-child > div:last-child", built: ".mtg-hosted-names", props: ["fontSize", "fontWeight", "lineHeight", "color", "marginTop"] },
  { name: "form card", design: "#rsvp", built: "#rsvp", props: ["paddingTop", "paddingLeft", "paddingBottom", "backgroundColor", "borderTopLeftRadius", "boxShadow", "width"] },
  { name: "form heading", design: "#rsvp h2", built: "#rsvp h2", props: ["fontSize", "fontWeight", "lineHeight", "color"] },
  { name: "form label", design: 'label[for="g-name"]', built: 'label[for="g-name"]', props: ["fontSize", "fontWeight", "color", "marginBottom"] },
  { name: "form field", design: "#g-name", built: "#g-name", props: ["minHeight", "fontSize", "color", "borderTopColor", "borderTopLeftRadius", "paddingLeft", "width"] },
  { name: "email field", design: "#g-email", built: "#g-email", props: ["width", "minHeight"] },
  { name: "employees field", design: "#g-emp", built: "#g-emp", props: ["width", "minHeight", "fontSize"] },
  { name: "message field", design: "#g-msg", built: "#g-msg", props: ["width", "minHeight", "fontSize"] },
  { name: "consent", design: "#rsvp label:has(input[type=checkbox])", built: ".mtg-consent", props: ["fontSize", "lineHeight", "color", "columnGap"] },
  { name: "submit button", design: "#rsvp button.btn", built: ".mtg-submit", props: ["backgroundColor", "color", "minHeight", "fontSize", "fontWeight", "borderTopLeftRadius", "width", "borderTopWidth"] },
  { name: "what to expect section", design: "section:nth-of-type(2)", built: '[data-section="about"]', props: ["paddingTop", "paddingBottom", "backgroundColor"] },
  { name: "section bar", design: "section:nth-of-type(2) .wrap > div:first-child", built: '[data-section="about"] .mtg-bar', props: ["width", "height", "backgroundColor"] },
  { name: "section heading", design: "section:nth-of-type(2) h2", built: '[data-section="about"] .mtg-h2', props: ["fontSize", "fontWeight", "lineHeight", "letterSpacing", "color", "marginTop", "textAlign"] },
  { name: "expect card", design: ".g3 > div", built: ".mtg-card", props: ["paddingTop", "paddingLeft", "paddingBottom", "backgroundColor", "borderTopColor", "borderTopLeftRadius", "boxShadow", "width"] },
  { name: "expect card heading", design: ".g3 h3", built: ".mtg-card h3", props: ["fontSize", "fontWeight", "color", "marginTop"] },
  { name: "expect card text", design: ".g3 p", built: ".mtg-card p", props: ["fontSize", "lineHeight", "color", "marginTop"] },
  { name: "agenda list", design: "section:nth-of-type(4) .wrap > div:last-child", built: ".mtg-agenda", props: ["marginTop", "borderTopColor", "borderTopLeftRadius", "backgroundColor", "boxShadow", "width"] },
  { name: "agenda row", design: "section:nth-of-type(4) .wrap > div:last-child > div", built: ".mtg-agenda li", props: ["paddingTop", "paddingLeft", "borderBottomColor", "columnGap"] },
  { name: "agenda time", design: "section:nth-of-type(4) .wrap > div:last-child > div > div:first-child", built: ".mtg-agenda-time", props: ["fontSize", "fontWeight", "color", "width"] },
  { name: "agenda text", design: "section:nth-of-type(4) .wrap > div:last-child > div > div:last-child", built: ".mtg-agenda-text", props: ["fontSize", "lineHeight", "color"] },
  { name: "program band", design: "section:nth-of-type(5) .wrap > div", built: ".mtg-program", props: ["paddingTop", "paddingLeft", "borderTopLeftRadius", "backgroundColor", "width"] },
  { name: "program label", design: "section:nth-of-type(5) .wrap > div > div:last-child > div:first-child", built: ".mtg-program-label", props: ["fontSize", "fontWeight", "letterSpacing", "textTransform", "color"] },
  { name: "program heading", design: "section:nth-of-type(5) h2", built: ".mtg-program h2", props: ["fontSize", "fontWeight", "lineHeight", "color", "marginTop"] },
  { name: "program text", design: "section:nth-of-type(5) p", built: ".mtg-program p", props: ["fontSize", "lineHeight", "color", "marginTop"] },
  { name: "explore button", design: "section:nth-of-type(5) a.btn", built: ".mtg-program-buttons a:first-child", props: ["backgroundColor", "color", "minHeight", "fontSize", "fontWeight", "paddingLeft", "borderTopLeftRadius"] },
  { name: "download button", design: 'a[href="#program-pdf"]', built: "#program-pdf", props: ["color", "borderTopColor", "borderTopWidth", "minHeight", "fontSize", "fontWeight"] },
  { name: "footer", design: "footer", built: ".mtg-foot", props: ["backgroundColor", "color", "fontSize", "lineHeight", "paddingTop", "paddingBottom", "textAlign"] },
  { name: "footer link", design: "footer a", built: ".mtg-foot a", props: ["color"] },
];

test.describe("matches the design", () => {
  test("MeetingSetup.dc.html: the new group meeting page form", async ({ page, browser }) => {
    await signIn(page, "fay@e2e.test");
    await open(page, NEW);
    await expectAccessible(page);
    await expectToMatchDesign(page, browser, "MeetingSetup.dc.html", SETUP_PARTS);
  });

  test("MeetingPage.dc.html: the public page with co-chairs", async ({ browser }) => {
    await ensureGuestDay(browser);
    const guest = await visitor(browser);
    await guest.goto(at("foxtrot", "/meetings/ce-guest-day"));
    await expectToMatchDesign(guest, browser, "MeetingPage.dc.html", PAGE_PARTS, "h1");
    await guest.context().close();
  });
});
