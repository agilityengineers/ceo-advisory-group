import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { E2E_PORT } from "../../playwright.config";
import { answered, e2eDb, expectAccessible, expectNotFound, monthSlug, open, ready, sidebarLinks, signIn } from "./helpers";

/**
 * Get started: a new chair's guided first set-up, end to end. A chair who
 * accepts an invitation lands on it, goes through About you, Your groups,
 * When and where you meet, Your website and Review and publish, and ends
 * with a front page, a chair page and a meeting page that visitors can
 * open. Every check of what visitors see goes to the site's own address.
 *
 * It works on sites of its own, made in global-setup.ts and touched by no
 * other test:
 *
 *   kappa     chair kira, with nothing filled in: the whole journey
 *   lambda    chair lumi, and levi, the co-chair she invites
 *   sierra    chair sara: Finish later; co-chair seth: the keyboard
 *   tango     chair tara: skipping, and finishing without publishing;
 *             co-chair theo: View as
 *   uniform   chair uma, co-chair ursa (invited before Get started
 *             existed) and assistant ugo: who it is not for, and its switch
 *
 * There is no drawing for this screen, so nothing here measures it against
 * one. every-page.spec.ts walks each of its states on a phone and a wide
 * screen, and phone.spec.ts takes a chair through its first two steps.
 */

const at = (slug: string, pathname = "/") => `http://${slug}.localhost:${E2E_PORT}${pathname}`;
const started = (slug: string, step?: string) => `/dashboard/${slug}/get-started${step ? `?step=${step}` : ""}`;
/** The address of Get started for a site: with a step, that step; without, exactly the screen's own address. */
const on = (slug: string, step?: string) => new RegExp(`/dashboard/${slug}/get-started${step ? `\\?step=${step}` : ""}$`);

/** A date some days from now, as the date field takes it, and as the pages print it. */
const dateIn = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const printed = (date: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(new Date(`${date}T00:00:00Z`));

// A real one-pixel PNG.
const PHOTO = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

/** The links a chair's sidebar holds on a new site, once Get started has left it. */
const CHAIR_LINKS = ["Profile & integrations", "Front page", "Chair page", "Team & access", "Group meeting pages", "Speakers", "Guests & leads", "Trusted Advisors", "Add-ons"];

const STEPS = ["About you", "Your groups", "When and where you meet", "Your website", "Review and publish"];
const NOT_SAVED = "Nothing was saved yet. Check the fields marked below.";

const title = (page: Page) => page.getByRole("heading", { level: 1, name: "Get started" });
const stepHeading = (page: Page, name: string) => page.getByRole("heading", { level: 2, name, exact: true });
const stepList = (page: Page) => page.getByRole("navigation", { name: "Set-up steps" });
const save = (page: Page) => page.getByRole("button", { name: "Save and continue" });
const refusal = (page: Page, text: string) => page.getByRole("alert").filter({ hasText: text });
/** One group's card on "Your groups", by its place. */
const groupCard = (page: Page, index: number) => page.locator("section.gs-item").nth(index);
/** One step's block on "Review and publish". */
const summary = (page: Page, step: string) => page.locator(".gs-summary").filter({ has: page.getByRole("heading", { level: 3, name: new RegExp(`^${step}`) }) });

/** The step on screen, with its place among the steps and how many are ticked off. */
async function expectStep(page: Page, name: string, done: number) {
  await expect(title(page)).toBeVisible();
  await expect(stepHeading(page, name)).toBeVisible();
  await expect(page.locator(".gs-count")).toHaveText(`Step ${STEPS.indexOf(name) + 1} of 5`);
  await expect(page.getByText(`${done} of 5 done`, { exact: true })).toBeVisible();
  await expect(stepList(page).getByRole("link", { name, exact: true })).toHaveAttribute("aria-current", "step");
}

/** Presses the step's own button, and waits for the step it leads on to. */
async function saveAndContinue(page: Page, slug: string, next: string) {
  await save(page).click();
  await page.waitForURL(on(slug, next));
  await ready(page);
}

/** Presses the step's own button where the save is refused, and waits for the server to say why. */
async function saveRefused(page: Page, message: string) {
  await answered(page, () => save(page).click());
  await expect(refusal(page, message)).toBeVisible();
}

/** Signs in as a chair whose set-up is waiting, and waits until the screen answers to its buttons. */
async function signInToSetUp(page: Page, email: string, slug: string) {
  await signIn(page, email);
  await expect(page).toHaveURL(on(slug));
  await ready(page);
}

/** A chair's own set-up, as it is stored. */
async function setUpOf(email: string): Promise<{ status: string; steps: string[] } | undefined> {
  const { rows } = await e2eDb().query(
    `select o.status, o.completed_steps as steps
       from chair_onboarding o
       join site_members m on m.id = o.member_id
       join users u on u.id = m.user_id
      where u.email = $1`,
    [email],
  );
  return rows[0];
}

/** The groups one chair leads, in order. */
async function groupsOf(email: string): Promise<string[]> {
  const { rows } = await e2eDb().query(
    `select g.internal_name as name from groups g
       join group_chairs c on c.group_id = g.id
       join site_members m on m.id = c.member_id
       join users u on u.id = m.user_id
     where u.email = $1 order by c.sort, g.sort`,
    [email],
  );
  return rows.map((row) => row.name as string);
}

/** A site's meeting pages, as stored: page name and whether visitors can open it. */
async function meetingPagesOf(slug: string): Promise<{ slug: string; status: string }[]> {
  const { rows } = await e2eDb().query(`select m.slug, m.status from meeting_pages m join sites s on s.id = m.site_id where s.slug = $1 order by m.slug`, [slug]);
  return rows;
}

/** A visitor: a fresh browser with nobody signed in. */
async function visitor(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  return context.newPage();
}

/** The super admin turns a feature on or off for one site, on All chair sites. */
async function switchFeature(browser: Browser, name: string, site: string, turnOn: boolean) {
  const admin = await browser.newContext();
  const owner = await admin.newPage();
  await signIn(owner, "owner@e2e.test");
  await open(owner, "/admin/sites");
  const feature = owner.getByRole("switch", { name: `${name} for ${site}.localhost` });
  if ((await feature.getAttribute("aria-checked")) !== String(turnOn)) await answered(owner, () => feature.click());
  await expect(feature).toHaveAttribute("aria-checked", String(turnOn));
  await expect(feature).not.toHaveAttribute("data-busy", "true");
  await admin.close();
}

/* ------------------------------------------------------------------ the whole journey */

test.describe("a new chair, from first sign-in to a published site", () => {
  test.describe.configure({ mode: "serial" });

  const MEETING_DATE = dateIn(28);
  // Named after the group the page is for, and its month.
  const MEETING_PAGE = `kappa-chief-executives-${monthSlug(MEETING_DATE)}`;
  const about = {
    "First name": "Kira",
    "Last name": "Newchair",
    Title: "Vistage Chair",
    "Company or practice name": "Newchair Advisory",
    Phone: "(404) 555-0150",
    "Email people can reach you at": "kira@newchair.example",
    "City and state": "Atlanta, GA",
    "LinkedIn link": "https://www.linkedin.com/in/kira-newchair-example",
    "Booking link": "https://calendly.com/kira-newchair/15-minute-call",
    "Short bio": "Kira brings chief executives together to work through their hardest decisions.",
  };

  test("lands on Get started, which leads the menu and lists the steps", async ({ page }) => {
    await signInToSetUp(page, "kira@e2e.test", "kappa");
    await expect(page).toHaveTitle(/^Get started/);
    await expect(page.locator(".page-kicker")).toHaveText("kappa.localhost");
    expect(await sidebarLinks(page)).toEqual(["Get started", ...CHAIR_LINKS]);
    await expect(page.getByRole("navigation", { name: "Dashboard" }).getByRole("link", { name: "Get started" })).toHaveAttribute("aria-current", "page");

    await expectStep(page, "About you", 0);
    await expect(stepList(page).getByRole("link")).toHaveText(STEPS);
    await expect(stepList(page).locator(".gs-step-state")).toHaveText(["This step", "To do", "To do", "To do", "To do"]);
    await expect(page.getByRole("heading", { level: 2, name: "Your steps" })).toBeVisible();

    // The first step has nothing before it; the way out for now is in the header.
    await expect(page.getByRole("link", { name: "Back", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Skip this step" })).toHaveAttribute("href", started("kappa", "groups"));
    await expect(page.getByRole("button", { name: "Finish later" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Upload a photo" })).toBeVisible();
    await expectAccessible(page);
  });

  test("About you: an empty save is refused and keeps nothing; filled in, it leads on to Your groups", async ({ page }) => {
    await signInToSetUp(page, "kira@e2e.test", "kappa");

    await saveRefused(page, NOT_SAVED);
    await expect(page.getByText("Enter your first name.")).toBeVisible();
    await expect(page.getByText("Enter your last name.")).toBeVisible();
    // The button is at the foot of the step: the first field marked takes focus, so what is wrong is in front of the chair.
    await expect(page.getByLabel("First name")).toBeFocused();
    await expect(page.getByText("Enter your first name.")).toBeInViewport();
    await expect(page.getByLabel("First name")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByLabel("Last name")).toHaveAttribute("aria-invalid", "true");
    await expect(stepHeading(page, "About you")).toBeVisible();
    expect(await setUpOf("kira@e2e.test")).toEqual({ status: "in_progress", steps: [] });
    const kept = await e2eDb().query(
      `select 1 from chair_profiles p join site_members m on m.id = p.member_id join users u on u.id = m.user_id where u.email = 'kira@e2e.test'`,
    );
    expect(kept.rows).toEqual([]);

    // A mistake is pointed out, nothing typed is lost, and the photo is asked for again.
    for (const [label, value] of Object.entries(about)) await page.getByLabel(label, { exact: true }).fill(value);
    await page.getByLabel("Booking link").fill("not a link");
    await page.locator('input[name="photo"]').setInputFiles({ name: "kira.png", mimeType: "image/png", buffer: PHOTO });
    await expect(page.getByText("Save this step to keep the photo.")).toBeVisible();
    await saveRefused(page, NOT_SAVED);
    await expect(page.getByText("Enter the full link, such as https://example.com/you.")).toBeVisible();
    await expect(page.getByLabel("Booking link")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByLabel("Booking link")).toBeFocused();
    await expect(page.getByLabel("First name")).toHaveValue("Kira");
    await expect(page.getByLabel("Short bio")).toHaveValue(about["Short bio"]);
    await expect(page.getByText("Choose your photo again. It was not kept.")).toBeVisible();
    expect(await setUpOf("kira@e2e.test")).toEqual({ status: "in_progress", steps: [] });

    await page.getByLabel("Booking link").fill(about["Booking link"]);
    await page.locator('input[name="photo"]').setInputFiles({ name: "kira.png", mimeType: "image/png", buffer: PHOTO });
    await expect(page.getByText("Save this step to keep the photo.")).toBeVisible();
    await saveAndContinue(page, "kappa", "groups");

    await expectStep(page, "Your groups", 1);
    await expect(stepList(page).locator(".gs-step-state")).toHaveText(["Done", "This step", "To do", "To do", "To do"]);
    expect(await setUpOf("kira@e2e.test")).toEqual({ status: "in_progress", steps: ["about"] });

    // Back shows what was saved, photo included.
    await page.getByRole("link", { name: "Back", exact: true }).click();
    await page.waitForURL(on("kappa", "about"));
    await expect(page.getByLabel("First name")).toHaveValue("Kira");
    const photo = page.getByRole("img", { name: "Your photo" });
    const served = await page.request.get((await photo.getAttribute("src"))!);
    expect(served.status()).toBe(200);
    expect(served.headers()["content-type"]).toBe("image/png");
  });

  test("Your groups: one of a Vistage type and one of the chair's own", async ({ page }) => {
    // Signing in again picks up at the first step not done.
    await signInToSetUp(page, "kira@e2e.test", "kappa");
    await expectStep(page, "Your groups", 1);

    // A chair setting up for a first group starts with one empty card, which is not yet a group.
    await expect(page.locator("section.gs-item")).toHaveCount(1);
    await saveRefused(page, "Add at least one group, or choose Skip this step.");
    // No field is at fault here, so the message itself is brought into view.
    await expect(refusal(page, "Add at least one group, or choose Skip this step.")).toBeInViewport();
    await expectAccessible(page);
    expect(await groupsOf("kira@e2e.test")).toEqual([]);

    const first = groupCard(page, 0);
    await expect(first.getByLabel("Type", { exact: true }).locator("option")).toHaveText([
      "Chief Executive",
      "Small Business",
      "Trusted Advisor",
      "Key Executive",
      "Advancing Leader",
      "Emerging Leader",
      "Vistage Inside",
      "Another type",
    ]);
    await first.getByLabel("Group name").fill("Kappa Chief Executives");
    // The page address and the pages visitors read take the name visitors see.
    await first.getByLabel("Name visitors see").fill("Kappa Chief Executives");
    await first.getByLabel("Type", { exact: true }).selectOption({ label: "Chief Executive" });
    await first.getByLabel("Who this group is for and when it meets").fill("Chief executives of companies with $5M or more in revenue.");
    await expect(first.getByLabel("Type name")).toHaveCount(0);
    // One group cannot be removed: there is nothing to remove it down to.
    await expect(page.getByRole("button", { name: /^Remove/ })).toHaveCount(0);

    await page.getByRole("button", { name: "Add another group" }).click();
    const second = groupCard(page, 1);
    await second.getByLabel("Group name").fill("Kappa Peer Circle");
    await second.getByLabel("Type", { exact: true }).selectOption({ label: "Another type" });
    await expect(second.getByLabel("Type name")).toBeVisible();

    // A group added by mistake is taken away again.
    await page.getByRole("button", { name: "Add another group" }).click();
    await groupCard(page, 2).getByLabel("Group name").fill("Added by mistake");
    await page.getByRole("button", { name: "Remove Added by mistake" }).click();
    await expect(page.locator("section.gs-item")).toHaveCount(2);

    // A type of the chair's own needs its name.
    await saveRefused(page, "Nothing was saved yet. Check the groups marked below.");
    // The message sits under the box that is empty, and that box is the one marked.
    await expect(second.getByText("Choose a type for Kappa Peer Circle.")).toBeVisible();
    await expect(second.getByLabel("Type name")).toHaveAttribute("aria-invalid", "true");
    await expect(second.getByLabel("Type name")).toBeFocused();
    await expect(second.getByLabel("Type", { exact: true })).not.toHaveAttribute("aria-invalid", "true");
    // What was typed and chosen is still on screen.
    await expect(second.getByLabel("Type", { exact: true })).toHaveValue("custom");
    await expect(first.getByLabel("Type", { exact: true })).toHaveValue("ce");
    await expect(first.getByLabel("Group name")).toHaveValue("Kappa Chief Executives");
    await expectAccessible(page);
    expect(await groupsOf("kira@e2e.test")).toEqual([]);

    await second.getByLabel("Type name").fill("Peer circle");
    await saveAndContinue(page, "kappa", "logistics");
    await expectStep(page, "When and where you meet", 2);
    expect(await groupsOf("kira@e2e.test")).toEqual(["Kappa Chief Executives", "Kappa Peer Circle"]);
  });

  test("When and where you meet: the time zone, the usual meeting, and a next meeting date that drafts a page", async ({ page, browser }) => {
    await signInToSetUp(page, "kira@e2e.test", "kappa");
    await expectStep(page, "When and where you meet", 2);

    await expect(page.getByLabel("Your time zone")).toHaveValue("America/New_York");
    await page.getByLabel("Your time zone").selectOption({ label: "Central Time" });

    // The week and the day are asked of a monthly group only; any other rhythm is put in the chair's own words.
    await expect(page.getByLabel("How often you meet").locator("option")).toHaveText(["Choose", "Monthly", "Every six weeks", "Other"]);
    await expect(page.getByLabel("Which week")).toHaveCount(0);
    await page.getByLabel("How often you meet").selectOption({ label: "Other" });
    await expect(page.getByLabel("How the schedule works")).toBeVisible();
    await page.getByLabel("How often you meet").selectOption({ label: "Monthly" });
    await expect(page.getByLabel("How the schedule works")).toHaveCount(0);
    await page.getByLabel("Which week").selectOption({ label: "Second" });
    await page.getByLabel("Which day").selectOption({ label: "Tuesday" });
    await page.getByLabel("Usual venue").fill("The Commerce Club");
    await page.getByLabel("Venue address").fill("34 Broad St NW, Atlanta, GA");

    // Each group is asked for its own next meeting.
    await expect(page.getByLabel("Next meeting date for Kappa Chief Executives")).toHaveValue("");
    await expect(page.getByLabel("Next meeting date for Kappa Peer Circle")).toHaveValue("");
    await page.getByLabel("Next meeting date for Kappa Chief Executives").fill(MEETING_DATE);

    // An end before the start is refused, and nothing at all is kept: not the time zone, not a page.
    await page.getByLabel("Usual start time").fill("08:00");
    await page.getByLabel("Usual end time").fill("07:00");
    await saveRefused(page, NOT_SAVED);
    await expect(page.getByText("The end time must be after the start time.")).toBeVisible();
    await expect(page.getByLabel("Usual end time")).toBeFocused();
    await expect(page.getByText("The end time must be after the start time.")).toBeInViewport();
    await expect(page.getByLabel("Usual end time")).toHaveAttribute("aria-invalid", "true");
    // What was chosen and typed is still on screen.
    await expect(page.getByLabel("Your time zone")).toHaveValue("America/Chicago");
    await expect(page.getByLabel("How often you meet")).toHaveValue("monthly");
    await expect(page.getByLabel("Which week")).toHaveValue("second");
    await expect(page.getByLabel("Which day")).toHaveValue("tuesday");
    await expect(page.getByLabel("Usual start time")).toHaveValue("08:00");
    await expect(page.getByLabel("Usual venue")).toHaveValue("The Commerce Club");
    await expect(page.getByLabel("Next meeting date for Kappa Chief Executives")).toHaveValue(MEETING_DATE);
    expect((await e2eDb().query(`select time_zone from sites where slug = 'kappa'`)).rows).toEqual([{ time_zone: "America/New_York" }]);
    expect(await meetingPagesOf("kappa")).toEqual([]);
    await expectAccessible(page);

    // A next meeting is still to come: a date gone by is refused on its own line, and no page is made for it.
    await page.getByLabel("Usual end time").fill("16:00");
    await page.getByLabel("Next meeting date for Kappa Chief Executives").fill(dateIn(-10));
    await saveRefused(page, "Your usual meeting was saved. Check the dates marked below.");
    await expect(page.getByText("Choose a date from today on.")).toBeVisible();
    await expect(page.getByLabel("Next meeting date for Kappa Chief Executives")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByLabel("Next meeting date for Kappa Chief Executives")).toBeFocused();
    expect(await meetingPagesOf("kappa")).toEqual([]);
    // As the message says, the rest of the step was kept.
    expect((await e2eDb().query(`select time_zone from sites where slug = 'kappa'`)).rows).toEqual([{ time_zone: "America/Chicago" }]);
    await expectAccessible(page);

    await page.getByLabel("Next meeting date for Kappa Chief Executives").fill(MEETING_DATE);
    await saveAndContinue(page, "kappa", "website");
    await expectStep(page, "Your website", 3);
    expect((await e2eDb().query(`select time_zone from sites where slug = 'kappa'`)).rows).toEqual([{ time_zone: "America/Chicago" }]);
    // One page, for the one date given, and nobody can see it yet.
    expect(await meetingPagesOf("kappa")).toEqual([{ slug: MEETING_PAGE, status: "draft" }]);
    const guest = await visitor(browser);
    expect((await guest.goto(at("kappa", `/meetings/${MEETING_PAGE}`)))?.status()).toBe(404);
    await guest.context().close();

    // Back shows what was kept, and saving it again makes no second page.
    await page.getByRole("link", { name: "Back", exact: true }).click();
    await page.waitForURL(on("kappa", "logistics"));
    await ready(page);
    await expect(page.getByLabel("Your time zone")).toHaveValue("America/Chicago");
    await expect(page.getByLabel("How often you meet")).toHaveValue("monthly");
    await expect(page.getByLabel("Which week")).toHaveValue("second");
    await expect(page.getByLabel("Usual start time")).toHaveValue("08:00");
    await expect(page.getByLabel("Usual end time")).toHaveValue("16:00");
    await expect(page.getByLabel("Usual venue")).toHaveValue("The Commerce Club");
    await expect(page.getByLabel("Next meeting date for Kappa Chief Executives")).toHaveValue(MEETING_DATE);
    await expect(page.getByText("A meeting page is drafted for this date.")).toBeVisible();
    await saveAndContinue(page, "kappa", "website");
    expect(await meetingPagesOf("kappa")).toEqual([{ slug: MEETING_PAGE, status: "draft" }]);

    // A changed date moves that same page, and its page name with it while nobody has seen it.
    const OTHER_DATE = dateIn(29);
    for (const date of [OTHER_DATE, MEETING_DATE]) {
      await page.getByRole("link", { name: "Back", exact: true }).click();
      await page.waitForURL(on("kappa", "logistics"));
      await ready(page);
      await page.getByLabel("Next meeting date for Kappa Chief Executives").fill(date);
      await saveAndContinue(page, "kappa", "website");
      expect(await meetingPagesOf("kappa")).toEqual([{ slug: `kappa-chief-executives-${monthSlug(date)}`, status: "draft" }]);
    }
  });

  test("Your website and the review: what was entered, what publishing does, then Publish and finish", async ({ page, browser }) => {
    await signInToSetUp(page, "kira@e2e.test", "kappa");
    await expectStep(page, "Your website", 3);

    const designs = page.getByRole("group", { name: "Front page design" });
    await expect(designs.getByRole("radio")).toHaveCount(3);
    await expect(designs.getByRole("radio", { name: "Classic (original)" })).toBeChecked();
    await designs.getByRole("radio", { name: "Modern" }).check();
    await page.getByLabel("Business name line").fill("a Newchair Advisory, LLC Brand");
    await page.getByLabel("Address", { exact: true }).fill("34 Broad St NW, Atlanta, GA 30303");
    const where = page.getByRole("radiogroup", { name: "Where your chair page lives" });
    await expect(where.getByRole("radio", { name: /^A page on my own site/ })).toBeChecked();
    await expect(where.getByRole("radio", { name: /^The page Vistage provides/ })).not.toBeChecked();
    await expect(page.getByLabel("Link to the page Vistage provides for you")).toHaveValue("");
    await expectAccessible(page);

    // The page Vistage provides needs its link. Refused, with the design chosen still chosen: the design is kept in the draft, the choice is not.
    await where.getByRole("radio", { name: /^The page Vistage provides/ }).click();
    await saveRefused(page, "Your design and footer were saved. Check the field marked below.");
    await expect(page.getByText("Enter the link to your page on vistage.com, or choose a page on your own site.")).toBeVisible();
    await expect(page.getByLabel("Link to the page Vistage provides for you")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByLabel("Link to the page Vistage provides for you")).toBeFocused();
    await expect(designs.getByRole("radio", { name: "Modern" })).toBeChecked();
    await expect(designs.getByRole("radio", { name: "Classic (original)" })).not.toBeChecked();
    await expect(where.getByRole("radio", { name: /^The page Vistage provides/ })).toBeChecked();
    await expect(page.getByLabel("Business name line")).toHaveValue("a Newchair Advisory, LLC Brand");
    expect(
      (await e2eDb().query(`select f.draft->>'template' as draft, f.published->>'template' as published from site_front_pages f join sites s on s.id = f.site_id where s.slug = 'kappa'`)).rows,
    ).toEqual([{ draft: "modern", published: "classic" }]);
    expect((await e2eDb().query(`select count(*)::int as pages from chair_pages p join sites s on s.id = p.site_id where s.slug = 'kappa'`)).rows).toEqual([{ pages: 0 }]);
    await expectAccessible(page);

    await where.getByRole("radio", { name: /^A page on my own site/ }).click();
    await saveAndContinue(page, "kappa", "review");

    await expectStep(page, "Review and publish", 4);
    // The last step cannot be skipped.
    await expect(page.getByRole("link", { name: "Skip this step" })).toHaveCount(0);
    for (const step of ["About you", "Your groups", "When and where you meet", "Your website"]) {
      await expect(summary(page, step).locator(".pill")).toHaveText("Done");
    }
    for (const value of ["Kira Newchair", ...Object.values(about).slice(2), "Added"]) await expect(summary(page, "About you")).toContainText(value);
    await expect(summary(page, "About you").getByRole("link", { name: "Edit About you" })).toHaveAttribute("href", started("kappa", "about"));
    await expect(summary(page, "Your groups").locator("dd")).toHaveText(["Kappa Chief Executives, Chief Executive", "Kappa Peer Circle, Peer circle"]);
    await expect(summary(page, "When and where you meet").locator("dd")).toHaveText([
      "Central Time",
      "Second Tuesday of each month, 8:00 AM to 4:00 PM",
      "The Commerce Club, 34 Broad St NW, Atlanta, GA",
      printed(MEETING_DATE),
    ]);
    await expect(summary(page, "When and where you meet").locator("dt").last()).toHaveText("Next meeting, Kappa Chief Executives");
    await expect(summary(page, "Your website").locator("dd")).toHaveText(["Modern", "a Newchair Advisory, LLC Brand", "34 Broad St NW, Atlanta, GA 30303", "A page on my own site"]);

    await expect(page.getByRole("heading", { level: 3, name: "What publishing does" })).toBeVisible();
    await expect(page.locator(".gs-list li")).toHaveText([
      "Your front page at kappa.localhost changes to the Modern design, and every page gets the footer you gave.",
      "Your chair page is already live: it went live when you saved Your website.",
      `Your Chief Executive meeting page for ${printed(MEETING_DATE)} goes live, with the form guests use to ask for a seat.`,
    ]);
    await expect(page.getByRole("button", { name: "Finish without publishing" })).toBeVisible();
    await expectAccessible(page);

    // Until Publish, visitors see the front page the site started with and no meeting page.
    const guest = await visitor(browser);
    await guest.goto(at("kappa"));
    await expect(guest.locator(".mo")).toHaveCount(0);
    expect((await guest.goto(at("kappa", `/meetings/${MEETING_PAGE}`)))?.status()).toBe(404);

    await page.getByRole("button", { name: "Publish and finish" }).click();
    await page.waitForURL(on("kappa"));
    await expect(page.getByRole("heading", { level: 2, name: "You are set up" })).toBeVisible();
    await expect(page.getByText("Your site is live at kappa.localhost.", { exact: false })).toBeVisible();
    await expect(page.getByRole("heading", { level: 3 })).toHaveText(["Live now", "What to do next"]);
    const live = page.locator(".gs-next").first().getByRole("link");
    await expect(live).toHaveText(["Your front page", "Your chair page", `Your meeting page for ${printed(MEETING_DATE)}`]);
    expect(await live.evaluateAll((links) => links.map((link) => link.getAttribute("href")))).toEqual([
      `http://kappa.localhost:${E2E_PORT}`,
      at("kappa", "/chair/kira-newchair"),
      at("kappa", `/meetings/${MEETING_PAGE}`),
    ]);
    await expect(page.locator(".gs-next").last().getByRole("link")).toHaveText(["Front page", "Chair page", "Group meeting pages", "Guests & leads", "Team & access", "Profile & integrations"]);
    // Finished: nothing is left to put aside, and no step is on screen.
    await expect(page.getByRole("button", { name: "Finish later" })).toHaveCount(0);
    await expect(stepList(page)).toHaveCount(0);
    await expectAccessible(page);

    expect(await setUpOf("kira@e2e.test")).toEqual({ status: "completed", steps: ["about", "groups", "logistics", "website", "review"] });
    const { rows } = await e2eDb().query(
      `select log.metadata, actor.email as actor
         from audit_log log join sites site on site.id = log.site_id join users actor on actor.id = log.actor_user_id
        where site.slug = 'kappa' and log.action = 'onboarding.completed'`,
    );
    expect(rows).toEqual([{ actor: "kira@e2e.test", metadata: { published: true, frontPage: true, meetings: 1 } }]);
    await guest.context().close();
  });

  test("a visitor finds the front page, the chair page and the meeting page at the site's own address", async ({ page, browser }) => {
    const guest = await visitor(browser);
    await guest.goto(at("kappa"));
    await expect(guest.locator(".mo")).toHaveAttribute("data-template", "modern");
    // The chair leads the page: name, title, photo and bio, with the name linked to the chair page.
    await expect(guest.locator(".mo-who-label")).toHaveText("Group Facilitator");
    await expect(guest.locator(".mo-who-name")).toHaveText("Kira Newchair, Vistage Chair");
    await expect(guest.locator(".mo-who-name a")).toHaveAttribute("href", "/chair/kira-newchair");
    await expect(guest.locator(".mo-bubble img")).toHaveAttribute("src", /^\/files\/[0-9a-f-]{36}\/kira\.png$/);
    await expect(guest.locator(".mo-sec-hero")).toContainText(about["Short bio"]);
    await expect(guest.locator(".mo-head-phone")).toHaveText("(404) 555-0150");
    await expect(guest.locator(".mo-foot")).toContainText("a Newchair Advisory, LLC Brand");
    await expect(guest.locator(".mo-foot")).toContainText("34 Broad St NW, Atlanta, GA 30303");

    expect((await guest.goto(at("kappa", "/chair/kira-newchair")))?.status()).toBe(200);
    await expect(guest.getByRole("heading", { level: 1 })).toHaveText("Kira Newchair");
    // Visitors read each group by its type until it has a public name: never the Vistage name.
    await expect(guest.locator(".chp-group h3")).toHaveText(["Kappa Chief Executives", "Peer circle group"]);
    await expect(guest.locator(".chp-group-type")).toHaveText(["Chief Executive", "Peer circle"]);

    expect((await guest.goto(at("kappa", `/meetings/${MEETING_PAGE}`)))?.status()).toBe(200);
    await expect(guest.locator(".mtg-pill")).toHaveText("Chief Executive · Guest invitation");
    await expect(guest.locator('[data-fact="date"] .mtg-fact-value')).toHaveText(printed(MEETING_DATE));
    // The usual times, in the time zone the chair chose.
    await expect(guest.locator('[data-fact="time"] .mtg-fact-value')).toHaveText(/^8:00 AM to 4:00 PM C[SD]T$/);
    // Location starts off, as on every meeting page: the venue stays private until the chair shows it.
    await expect(guest.locator("body")).not.toContainText("Commerce Club");
    await expect(guest.getByLabel("Full name")).toBeVisible();
    await expect(guest.getByRole("button", { name: "Request my seat" })).toBeVisible();
    await guest.context().close();

    // On the dashboard the page stands as published, and Get started has left the menu.
    await signIn(page, "kira@e2e.test");
    await expect(page).toHaveURL(/\/dashboard\/kappa\/front-page$/);
    expect(await sidebarLinks(page)).toEqual(CHAIR_LINKS);
    await open(page, "/dashboard/kappa/meetings");
    const row = page.locator(".ml-table tbody tr");
    await expect(row).toHaveCount(1);
    await expect(row.locator("td").nth(0)).toHaveText("Chief Executive");
    await expect(row.locator(".pill")).toHaveText("Published");
    await expect(row.getByRole("link", { name: new RegExp(`kappa\\.localhost/meetings/${MEETING_PAGE}`) })).toBeVisible();

    // Its address still answers, and says so whatever step is asked for.
    for (const path of [started("kappa"), started("kappa", "about"), started("kappa", "review")]) {
      await open(page, path);
      await expect(page.getByRole("heading", { level: 2, name: "You are set up" })).toBeVisible();
      await expect(page.getByRole("button", { name: /Save and continue|Publish and finish|Finish/ })).toHaveCount(0);
    }
  });

  test("nothing is kept twice: the profile, the groups and the meeting page hold what the steps saved", async ({ page }) => {
    await signIn(page, "kira@e2e.test");
    await open(page, "/dashboard/kappa/profile");
    for (const [label, value] of Object.entries(about)) await expect(page.getByLabel(label, { exact: true })).toHaveValue(value);
    await expect(page.getByRole("img", { name: "Your photo" })).toHaveAttribute("src", /^\/files\/[0-9a-f-]{36}\/kira\.png$/);

    await open(page, "/dashboard/kappa/chair-page");
    const groups = await page
      .locator(".cp-groups tbody tr")
      .evaluateAll((rows) => rows.map((row) => [...row.querySelectorAll("th, td")].slice(0, 3).map((cell) => (cell.querySelector(".row-title") ?? cell).textContent?.trim())));
    expect(groups).toEqual([
      ["Kappa Chief Executives", "Chief Executive", "Next meeting page"],
      ["Kappa Peer Circle", "Peer circle", "Next meeting page"],
    ]);
    await expect(page.getByRole("radio", { name: /^A page on my own site/ })).toBeChecked();

    await open(page, "/dashboard/kappa/meetings");
    await page.getByRole("link", { name: /^Edit / }).click();
    await page.waitForURL(/\/dashboard\/kappa\/meetings\/[0-9a-f-]{36}$/);
    await expect(page.getByLabel("Date")).toHaveValue(MEETING_DATE);
    await expect(page.getByLabel("Start time")).toHaveValue("08:00");
    await expect(page.getByLabel("End time")).toHaveValue("16:00");
    await expect(page.getByLabel("Venue address or Zoom link")).toHaveValue("The Commerce Club, 34 Broad St NW, Atlanta, GA");
    await expect(page.getByRole("switch", { name: "Show Location", exact: true })).toHaveAttribute("aria-checked", "false");

    await open(page, "/dashboard/kappa/front-page");
    await expect(page.getByRole("radio", { name: "Modern" })).toBeChecked();
  });
});

/* ------------------------------------------------------------------ Finish later */

test("Finish later puts the set-up aside: the chair lands where any chair does, and the menu link picks it up again", async ({ page }) => {
  await signInToSetUp(page, "sara@e2e.test", "sierra");
  await expectStep(page, "About you", 0);
  await page.getByRole("button", { name: "Finish later" }).click();
  // Her profile has no name yet, so Profile & integrations, as for any chair.
  await page.waitForURL(/\/dashboard\/sierra\/profile$/);
  expect(await setUpOf("sara@e2e.test")).toEqual({ status: "skipped", steps: [] });
  expect(await sidebarLinks(page)).toEqual(["Get started", ...CHAIR_LINKS]);

  // Signing in no longer sends her to it.
  await signIn(page, "sara@e2e.test");
  await expect(page).toHaveURL(/\/dashboard\/sierra\/profile$/);
  await ready(page);

  // The link opens it at the first step not done, with nothing left to put aside.
  await page.getByRole("navigation", { name: "Dashboard" }).getByRole("link", { name: "Get started" }).click();
  await page.waitForURL(on("sierra"));
  await ready(page);
  await expectStep(page, "About you", 0);
  await expect(page.getByRole("button", { name: "Finish later" })).toHaveCount(0);
  await page.getByLabel("First name").fill("Sara");
  await page.getByLabel("Last name").fill("Chair");
  await saveAndContinue(page, "sierra", "groups");
  expect(await setUpOf("sara@e2e.test")).toEqual({ status: "skipped", steps: ["about"] });

  // With a name on her profile she lands on Front page, and the link is still there.
  await signIn(page, "sara@e2e.test");
  await expect(page).toHaveURL(/\/dashboard\/sierra\/front-page$/);
  await ready(page);
  expect(await sidebarLinks(page)).toEqual(["Get started", ...CHAIR_LINKS]);
  await page.getByRole("navigation", { name: "Dashboard" }).getByRole("link", { name: "Get started" }).click();
  await page.waitForURL(on("sierra"));
  await expectStep(page, "Your groups", 1);

  const { rows } = await e2eDb().query(
    `select actor.email as actor from audit_log log join sites site on site.id = log.site_id join users actor on actor.id = log.actor_user_id
      where site.slug = 'sierra' and log.action = 'onboarding.set_aside'`,
  );
  expect(rows).toEqual([{ actor: "sara@e2e.test" }]);
});

/* ------------------------------------------------------------------ skipping, and finishing without publishing */

test.describe("a chair who skips", () => {
  test.describe.configure({ mode: "serial" });

  const MEETING_DATE = dateIn(35);
  // A chair with no group yet: named after the meeting type, and its month.
  const MEETING_PAGE = `small-business-${monthSlug(MEETING_DATE)}`;

  test("Skip this step moves on and ticks nothing, and finishing waits for the chair's name", async ({ page }) => {
    await signInToSetUp(page, "tara@e2e.test", "tango");
    await expectStep(page, "About you", 0);
    for (const [next, name] of [
      ["groups", "Your groups"],
      ["logistics", "When and where you meet"],
      ["website", "Your website"],
      ["review", "Review and publish"],
    ]) {
      await page.getByRole("link", { name: "Skip this step" }).click();
      await page.waitForURL(on("tango", next));
      await expectStep(page, name, 0);
    }
    await ready(page);
    expect(await setUpOf("tara@e2e.test")).toEqual({ status: "in_progress", steps: [] });
    await expect(stepList(page).locator(".gs-step-state")).toHaveText(["To do", "To do", "To do", "To do", "This step"]);

    // The review says what is missing. Only the name is needed; the rest can wait.
    await expect(summary(page, "About you").locator(".pill")).toHaveText("Needed");
    await expect(summary(page, "About you")).toContainText("Still needed: your first name and your last name.");
    await expect(summary(page, "About you")).toContainText("Nothing added yet.");
    await expect(summary(page, "Your groups").locator(".pill")).toHaveText("Not done yet");
    await expect(summary(page, "Your groups")).toContainText("No groups added yet.");
    await expect(summary(page, "When and where you meet").locator(".pill")).toHaveText("Not done yet");
    await expect(summary(page, "When and where you meet").locator("dd")).toHaveText(["Eastern Time"]);
    await expect(summary(page, "Your website").locator("dd")).toHaveText(["Classic (original)"]);
    await expect(page.locator(".gs-list li")).toHaveText([
      "Your front page is already live at tango.localhost. Nothing there changes.",
      "No meeting page is waiting to be published.",
    ]);
    // Nothing would change for visitors, so there is one way to finish.
    await expect(page.getByRole("button", { name: "Finish", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Publish and finish" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Finish without publishing" })).toHaveCount(0);
    await expectAccessible(page);

    await answered(page, () => page.getByRole("button", { name: "Finish", exact: true }).click());
    await expect(refusal(page, "Not finished yet. Open About you, check your first name and your last name, and save that step.")).toBeInViewport();
    await expect(stepHeading(page, "Review and publish")).toBeVisible();
    expect(await setUpOf("tara@e2e.test")).toEqual({ status: "in_progress", steps: [] });
  });

  test("Finish without publishing keeps the meeting page a draft and the front page as visitors know it", async ({ page, browser }) => {
    await signInToSetUp(page, "tara@e2e.test", "tango");
    await expectStep(page, "About you", 0);
    await page.getByLabel("First name").fill("Tara");
    await page.getByLabel("Last name").fill("Chair");
    await saveAndContinue(page, "tango", "groups");
    await page.getByRole("link", { name: "Skip this step" }).click();
    await page.waitForURL(on("tango", "logistics"));
    await ready(page);
    await expectStep(page, "When and where you meet", 1);

    // A chair with no group yet is asked for one meeting, and its type.
    await expect(page.getByLabel("Meeting type").locator("option")).toHaveText([
      "Chief Executive",
      "Small Business",
      "Trusted Advisor",
      "Key Executive",
      "Advancing Leader",
      "Emerging Leader",
      "Vistage Inside",
      "Custom event",
    ]);
    await page.getByLabel("Meeting type").selectOption({ label: "Small Business" });
    await page.getByLabel("Next meeting date", { exact: true }).fill(MEETING_DATE);
    await expectAccessible(page);
    await saveAndContinue(page, "tango", "website");
    await page.getByRole("group", { name: "Front page design" }).getByRole("radio", { name: "Midnight" }).check();
    await saveAndContinue(page, "tango", "review");

    await expectStep(page, "Review and publish", 3);
    await expect(summary(page, "Your groups").locator(".pill")).toHaveText("Not done yet");
    await expect(page.locator(".gs-list li")).toHaveText([
      "Your front page at tango.localhost changes to the Midnight design.",
      "Your chair page is already live: it went live when you saved Your website.",
      `Your Small Business meeting page for ${printed(MEETING_DATE)} goes live, with the form guests use to ask for a seat.`,
    ]);
    await expect(page.getByRole("button", { name: "Publish and finish" })).toBeVisible();
    await page.getByRole("button", { name: "Finish without publishing" }).click();
    await page.waitForURL(on("tango"));
    await expect(page.getByRole("heading", { level: 2, name: "You are set up" })).toBeVisible();
    // The chair page is live from the moment its step was saved; the meeting page is not.
    await expect(page.locator(".gs-next").first().getByRole("link")).toHaveText(["Your front page", "Your chair page"]);
    await expect(page.getByText("One meeting page is still a draft. Review and publish when you are ready.")).toBeVisible();
    expect(await setUpOf("tara@e2e.test")).toEqual({ status: "completed", steps: ["about", "logistics", "website", "review"] });

    // Visitors: the front page they knew, and no meeting page.
    const guest = await visitor(browser);
    await guest.goto(at("tango"));
    await expect(guest.locator(".mo")).toHaveCount(0);
    await expect(guest.locator(".cl-foot")).toBeVisible();
    expect((await guest.goto(at("tango", `/meetings/${MEETING_PAGE}`)))?.status()).toBe(404);
    await guest.context().close();
    expect(await meetingPagesOf("tango")).toEqual([{ slug: MEETING_PAGE, status: "draft" }]);

    // The draft holds the new design, for the chair to publish from Front page.
    const stored = await e2eDb().query(`select f.draft->>'template' as draft, f.published->>'template' as published from site_front_pages f join sites s on s.id = f.site_id where s.slug = 'tango'`);
    expect(stored.rows).toEqual([{ draft: "midnight", published: "classic" }]);
    await page.goto("/preview/tango");
    await expect(page.locator(".mo")).toHaveAttribute("data-template", "midnight");
    await open(page, "/dashboard/tango/meetings");
    await expect(page.locator(".ml-table tbody tr .pill")).toHaveText(["Draft"]);

    const { rows } = await e2eDb().query(
      `select log.metadata from audit_log log join sites site on site.id = log.site_id where site.slug = 'tango' and log.action = 'onboarding.completed'`,
    );
    expect(rows).toEqual([{ metadata: { published: false, frontPage: false, meetings: 0 } }]);
  });
});

/* ------------------------------------------------------------------ a co-chair's own set-up */

test.describe("a co-chair invited from Team & access", () => {
  test.describe.configure({ mode: "serial" });

  const MEETING_DATE = dateIn(42);

  test("the chair sets up the site, then invites her co-chair", async ({ page }) => {
    await signInToSetUp(page, "lumi@e2e.test", "lambda");
    // The name that came with her invitation is already on the step.
    await expectStep(page, "About you", 0);
    await expect(page.getByLabel("First name")).toHaveValue("Lumi");
    await expect(page.getByLabel("Last name")).toHaveValue("Chair");
    await expect(page.getByLabel("Phone")).toHaveValue("(404) 555-0141");
    await saveAndContinue(page, "lambda", "groups");

    await groupCard(page, 0).getByLabel("Group name").fill("Lambda Chief Executives");
    await saveAndContinue(page, "lambda", "logistics");
    await page.getByLabel("Your time zone").selectOption({ label: "Mountain Time" });
    await page.getByLabel("Next meeting date for Lambda Chief Executives").fill(MEETING_DATE);
    await saveAndContinue(page, "lambda", "website");
    await page.getByRole("group", { name: "Front page design" }).getByRole("radio", { name: "Midnight" }).check();
    await saveAndContinue(page, "lambda", "review");
    await expectStep(page, "Review and publish", 4);

    await open(page, "/dashboard/lambda/team");
    await page.getByLabel("Email address").fill("levi@e2e.test");
    await page.getByLabel("Role", { exact: true }).selectOption({ label: "Co-chair" });
    await page.getByRole("button", { name: "Send invite" }).click();
    await expect(page.getByRole("status").filter({ hasText: "An invitation is on its way to levi@e2e.test" })).toBeVisible();
    // The invitation itself asks for the guided set-up, as every chair's and co-chair's does.
    const { rows } = await e2eDb().query(`select meta from invitations where email = 'levi@e2e.test'`);
    expect(rows).toEqual([{ meta: { onboarding: true } }]);
  });

  test("the co-chair lands on a set-up of his own, with the site as the chair left it", async ({ page }) => {
    await signInToSetUp(page, "levi@e2e.test", "lambda");
    await expect(page.getByText("Signed in as")).toContainText("Co-chair");
    expect(await sidebarLinks(page)).toEqual(["Get started", ...CHAIR_LINKS]);
    // His own steps start from nothing, whatever the chair has done.
    await expectStep(page, "About you", 0);
    await expect(page.getByLabel("First name")).toHaveValue("");
    expect(await setUpOf("levi@e2e.test")).toEqual({ status: "in_progress", steps: [] });
    expect(await setUpOf("lumi@e2e.test")).toEqual({ status: "in_progress", steps: ["about", "groups", "logistics", "website"] });

    // A co-chair who joins later leads every group the site already has: the chair's group is on his list too.
    await open(page, started("lambda", "groups"));
    await expect(page.locator("section.gs-item")).toHaveCount(1);
    await expect(groupCard(page, 0).getByLabel("Group name")).toHaveValue("Lambda Chief Executives");
    expect(await groupsOf("levi@e2e.test")).toEqual(["Lambda Chief Executives"]);

    // What the site shares is as the chair left it: the time zone and the template.
    await open(page, started("lambda", "logistics"));
    await expect(page.getByLabel("Your time zone")).toHaveValue("America/Denver");
    // The chair already drafted that group's next meeting page: he is shown it, not asked again.
    await expect(page.getByText(`A meeting page for ${printed(MEETING_DATE)} is already drafted.`)).toBeVisible();
    await expect(page.getByRole("link", { name: "Open that meeting page, for Lambda Chief Executives" })).toBeVisible();
    await expectAccessible(page);
    await open(page, started("lambda", "website"));
    await expect(page.getByRole("group", { name: "Front page design" }).getByRole("radio", { name: "Midnight" })).toBeChecked();
  });

  test("a group he adds is the site's, led by both of them, and the chair's set-up is where she left it", async ({ page }) => {
    await signInToSetUp(page, "levi@e2e.test", "lambda");
    await page.getByLabel("First name").fill("Levi");
    await page.getByLabel("Last name").fill("Cochair");
    await saveAndContinue(page, "lambda", "groups");
    await page.getByRole("button", { name: "Add another group" }).click();
    await groupCard(page, 1).getByLabel("Group name").fill("Lambda Key Executives");
    await groupCard(page, 1).getByLabel("Type", { exact: true }).selectOption({ label: "Key Executive" });
    await saveAndContinue(page, "lambda", "logistics");
    await expect(page.getByLabel("Next meeting date for Lambda Key Executives")).toHaveValue("");

    // A new group starts led by every chair of the site.
    expect(await groupsOf("levi@e2e.test")).toEqual(["Lambda Chief Executives", "Lambda Key Executives"]);
    expect(await groupsOf("lumi@e2e.test")).toEqual(["Lambda Chief Executives", "Lambda Key Executives"]);
    expect(await setUpOf("levi@e2e.test")).toEqual({ status: "in_progress", steps: ["about", "groups"] });

    await signInToSetUp(page, "lumi@e2e.test", "lambda");
    await expectStep(page, "Review and publish", 4);
    await expect(summary(page, "Your groups").locator("dd")).toHaveText(["Lambda Chief Executives, Chief Executive", "Lambda Key Executives, Key Executive"]);
    await expect(summary(page, "About you")).toContainText("Lumi Chair");
  });
});

/* ------------------------------------------------------------------ who it is not for */

test.describe("who Get started is for", () => {
  test.describe.configure({ mode: "serial" });

  test("the chair has it; her assistant, a co-chair invited before it existed and the super admin do not", async ({ page }) => {
    // A set-up is open on the site, so anything refused below is refused to the person, not for want of one.
    await signInToSetUp(page, "uma@e2e.test", "uniform");
    await expectStep(page, "About you", 0);

    // An assistant, even one given Profile & integrations, the screen the first step saves to.
    await signIn(page, "ugo@e2e.test");
    await expect(page).toHaveURL(/\/dashboard\/uniform\/profile$/);
    expect(await sidebarLinks(page)).toEqual(["Profile & integrations", "Group meeting pages", "Guests & leads"]);
    await expectNotFound(page, started("uniform"));
    await expectNotFound(page, started("uniform", "about"));

    // A co-chair whose invitation carries no mark lands as chairs always have, and has no set-up.
    await signIn(page, "ursa@e2e.test");
    await expect(page).toHaveURL(/\/dashboard\/uniform\/profile$/);
    await expect(page.getByText("Signed in as")).toContainText("Co-chair");
    expect(await sidebarLinks(page)).toEqual(CHAIR_LINKS);
    await expectNotFound(page, started("uniform"));
    expect(await setUpOf("ursa@e2e.test")).toBeUndefined();

    // The super admin can open the site's screens, but a chair's set-up is the chair's.
    await signIn(page, "owner@e2e.test");
    expect((await page.goto("/dashboard/uniform/profile"))?.status()).toBe(200);
    expect(await sidebarLinks(page)).not.toContain("Get started");
    await expectNotFound(page, started("uniform"));
    // Nor is there one on the platform's own site, which has no chair.
    await expectNotFound(page, started("main"));

    // A chair of another site has no way in either.
    await signIn(page, "alice@e2e.test");
    await expectNotFound(page, started("uniform"));
  });

  test("switched off for the site, it is gone for the chair too; switched on again, it is back where she left off", async ({ page, browser }) => {
    await signInToSetUp(page, "uma@e2e.test", "uniform");
    await saveAndContinue(page, "uniform", "groups");
    await expectStep(page, "Your groups", 1);

    await switchFeature(browser, "Get started", "uniform", false);
    // The step still open in her window can no longer save: the server refuses the write.
    await groupCard(page, 0).getByLabel("Group name").fill("Uniform Chief Executives");
    await saveRefused(page, "You do not have access to do that.");
    expect(await groupsOf("uma@e2e.test")).toEqual([]);
    expect(await setUpOf("uma@e2e.test")).toEqual({ status: "in_progress", steps: ["about"] });

    // No link, no page, and she lands where a chair with a name on her profile lands.
    await signIn(page, "uma@e2e.test");
    await expect(page).toHaveURL(/\/dashboard\/uniform\/front-page$/);
    expect(await sidebarLinks(page)).toEqual(CHAIR_LINKS);
    await expectNotFound(page, started("uniform"));
    await expectNotFound(page, started("uniform", "groups"));
    // Her progress is kept while it is off.
    expect(await setUpOf("uma@e2e.test")).toEqual({ status: "in_progress", steps: ["about"] });

    await switchFeature(browser, "Get started", "uniform", true);
    await signInToSetUp(page, "uma@e2e.test", "uniform");
    await expectStep(page, "Your groups", 1);
    expect(await sidebarLinks(page)).toEqual(["Get started", ...CHAIR_LINKS]);
  });

  test("with the menu grouped by work area, it leads the menu under a heading of its own", async ({ page, browser }) => {
    const admin = await browser.newContext();
    const owner = await admin.newPage();
    await signIn(owner, "owner@e2e.test");
    await open(owner, "/admin/sites");
    await answered(owner, async () => {
      await owner.getByLabel("Menu grouping for Uniform CEO Group").selectOption({ label: "By work area (5 groups)" });
    });
    await expect(owner.getByLabel("Menu grouping for Uniform CEO Group")).toBeEnabled();
    await expect(owner.getByLabel("Menu grouping for Uniform CEO Group")).toHaveValue("by_area");
    await admin.close();

    await signInToSetUp(page, "uma@e2e.test", "uniform");
    const nav = page.getByRole("navigation", { name: "Dashboard" });
    expect(await nav.getByRole("group").evaluateAll((groups) => groups.map((group) => group.getAttribute("aria-label")))).toEqual([
      "Start here",
      "Website & pages",
      "Meetings & events",
      "Guests & add-ons",
      "Settings",
    ]);
    await expect(nav.getByRole("group", { name: "Start here" }).getByRole("link")).toHaveText(["Get started"]);
    expect((await sidebarLinks(page))[0]).toBe("Get started");

    // Her assistant's menu has no such heading: it would lead nowhere.
    await signIn(page, "ugo@e2e.test");
    await expect(page.getByRole("navigation", { name: "Dashboard" }).getByRole("group", { name: "Start here" })).toHaveCount(0);
    expect(await sidebarLinks(page)).not.toContain("Get started");
  });
});

/* ------------------------------------------------------------------ View as */

test("the super admin, viewing as a new chair, lands on their set-up and saves a step for them", async ({ page }) => {
  // People lists those who have signed in: the co-chair signs in once and does nothing more.
  await signInToSetUp(page, "theo@e2e.test", "tango");

  const bar = page.getByRole("complementary", { name: "View as" });
  await signIn(page, "owner@e2e.test");
  await open(page, "/admin/people");
  await page.getByLabel("Find a person").fill("theo@e2e.test");
  // He has given no name yet, so People calls him by the one on his invitation.
  await page.getByRole("button", { name: "View as Theo Cochair" }).click();
  await expect(bar).toBeVisible();
  // Where he would land himself.
  await expect(page).toHaveURL(on("tango"));
  await ready(page);
  await expect(bar).toContainText("theo@e2e.test");
  await expect(page.locator(".dash-who")).toContainText("Viewing as");
  expect(await sidebarLinks(page)).toEqual(["Get started", ...CHAIR_LINKS]);
  await expectStep(page, "About you", 0);

  await page.getByLabel("First name").fill("Theo");
  await page.getByLabel("Last name").fill("Cochair");
  await saveAndContinue(page, "tango", "groups");
  await expect(bar).toBeVisible();
  await expectStep(page, "Your groups", 1);

  // Saved for him, and recorded under both names.
  const { rows } = await e2eDb().query(
    `select actor.email as actor, admin.email as admin
       from audit_log log
       join sites site on site.id = log.site_id
       join users actor on actor.id = log.actor_user_id
       left join users admin on admin.id = log.impersonator_user_id
      where site.slug = 'tango' and log.action = 'profile.saved' and actor.email = 'theo@e2e.test'`,
  );
  expect(rows).toEqual([{ actor: "theo@e2e.test", admin: "owner@e2e.test" }]);
  expect(await setUpOf("theo@e2e.test")).toEqual({ status: "in_progress", steps: ["about"] });

  await page.getByRole("button", { name: /^Stop viewing as/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "People" })).toBeVisible();

  // He finds the step done when he next signs in.
  await signInToSetUp(page, "theo@e2e.test", "tango");
  await expectStep(page, "Your groups", 1);
});

/* ------------------------------------------------------------------ the keyboard */

test.describe("from the keyboard alone", () => {
  /** Tab (or Shift+Tab) until this has focus. */
  async function tabTo(page: Page, target: Locator, key: "Tab" | "Shift+Tab" = "Tab") {
    for (let presses = 0; presses < 80; presses += 1) {
      if (await target.evaluate((element) => element === document.activeElement)) return;
      await page.keyboard.press(key);
    }
    throw new Error("The keyboard never reached it.");
  }

  /** True while focus is on something inside the step's own form. */
  const focusIsInStep = (page: Page) => page.evaluate(() => Boolean(document.activeElement && document.activeElement !== document.body && document.activeElement.closest("form.gs-form")));

  test("About you is filled in and saved with Tab, typing and Enter, and a refused save never loses focus", async ({ page }) => {
    await signInToSetUp(page, "seth@e2e.test", "sierra");
    await expectStep(page, "About you", 0);

    // Every field is reached in the order it is drawn, the photo button first.
    await tabTo(page, page.getByRole("button", { name: "Upload a photo" }));
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("First name")).toBeFocused();

    // Tab on to the step's own button and press it with nothing typed. Refused: focus is not dropped
    // to the top of the page, it goes to the first field that needs an answer.
    await tabTo(page, save(page));
    await answered(page, () => page.keyboard.press("Enter"));
    await expect(refusal(page, NOT_SAVED)).toBeVisible();
    await expect(page.getByText("Enter your first name.")).toBeVisible();
    await expect(save(page)).toBeEnabled();
    expect(await focusIsInStep(page), "focus after a refused save from the button").toBe(true);
    await expect(page.getByLabel("First name")).toBeFocused();

    // From there, type through every field in turn.
    const typed: [string, string][] = [
      ["First name", "Seth"],
      ["Last name", "Cochair"],
      ["Title", "Vistage Chair"],
      ["Company or practice name", "Cochair Advisory"],
      ["Phone", "(404) 555-0160"],
      ["Email people can reach you at", "not an address"],
      ["City and state", "Macon, GA"],
      ["LinkedIn link", "https://www.linkedin.com/in/seth-cochair-example"],
      ["Booking link", "https://calendly.com/seth-cochair/15-minute-call"],
      ["Short bio", "Seth works with owners of family companies."],
    ];
    for (const [label, value] of typed) {
      await expect(page.getByLabel(label, { exact: true })).toBeFocused();
      await page.keyboard.type(value);
      if (label !== "Short bio") await page.keyboard.press("Tab");
    }

    // Enter in a field sends the step. The address is refused, and focus is still in the step.
    await tabTo(page, page.getByLabel("Booking link"), "Shift+Tab");
    await answered(page, () => page.keyboard.press("Enter"));
    await expect(refusal(page, NOT_SAVED)).toBeVisible();
    await expect(page.getByText("Enter an email address, such as you@example.com.")).toBeVisible();
    expect(await focusIsInStep(page), "focus after a refused save from a field").toBe(true);
    await expect(page.getByLabel("Email people can reach you at")).toBeFocused();

    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("seth@cochair.example");
    await page.keyboard.press("Enter");
    await page.waitForURL(on("sierra", "groups"));
    await expectStep(page, "Your groups", 1);

    const { rows } = await e2eDb().query(
      `select p.first_name, p.last_name, p.public_email, p.short_bio
         from chair_profiles p join site_members m on m.id = p.member_id join users u on u.id = m.user_id where u.email = 'seth@e2e.test'`,
    );
    expect(rows).toEqual([{ first_name: "Seth", last_name: "Cochair", public_email: "seth@cochair.example", short_bio: "Seth works with owners of family companies." }]);
  });

  test("Your website: the designs and the chair page choice move with the arrow keys, and Enter on the button saves", async ({ page }) => {
    await signIn(page, "seth@e2e.test");
    await open(page, started("sierra", "website"));
    await expect(stepHeading(page, "Your website")).toBeVisible();

    const designs = page.getByRole("group", { name: "Front page design" });
    await tabTo(page, designs.getByRole("radio", { name: "Classic (original)" }));
    await page.keyboard.press("ArrowDown");
    await expect(designs.getByRole("radio", { name: "Modern" })).toBeFocused();
    await expect(designs.getByRole("radio", { name: "Modern" })).toBeChecked();

    await tabTo(page, page.getByLabel("Business name line"));
    await page.keyboard.type("a Cochair Advisory, LLC Brand");

    // The two cards are one stop: the arrow keys move the choice and take focus with it.
    const where = page.getByRole("radiogroup", { name: "Where your chair page lives" });
    await tabTo(page, where.getByRole("radio", { name: /^A page on my own site/ }));
    await page.keyboard.press("ArrowRight");
    await expect(where.getByRole("radio", { name: /^The page Vistage provides/ })).toBeFocused();
    await expect(where.getByRole("radio", { name: /^The page Vistage provides/ })).toBeChecked();
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Link to the page Vistage provides for you")).toBeFocused();

    // Vistage's page needs its link: refused from the button, and focus stays in the step.
    await tabTo(page, save(page));
    await answered(page, () => page.keyboard.press("Enter"));
    await expect(refusal(page, "Your design and footer were saved. Check the field marked below.")).toBeVisible();
    await expect(page.getByText("Enter the link to your page on vistage.com, or choose a page on your own site.")).toBeVisible();
    await expect(save(page)).toBeEnabled();
    expect(await focusIsInStep(page), "focus after a refused save").toBe(true);
    await expect(page.getByLabel("Link to the page Vistage provides for you")).toBeFocused();
    // What was chosen is still chosen.
    await expect(designs.getByRole("radio", { name: "Modern" })).toBeChecked();
    await expect(where.getByRole("radio", { name: /^The page Vistage provides/ })).toBeChecked();

    await page.keyboard.type("https://www.vistage.com/chairs/seth.cochair");
    await tabTo(page, save(page));
    await page.keyboard.press("Enter");
    await page.waitForURL(on("sierra", "review"));
    await expect(stepHeading(page, "Review and publish")).toBeVisible();
    await expect(summary(page, "Your website").locator("dd")).toHaveText(["Modern", "a Cochair Advisory, LLC Brand", "The page Vistage provides"]);
  });
});
