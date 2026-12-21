import { expect, test } from "@playwright/test";
import { E2E_PORT } from "../../playwright.config";
import { expectAccessible, expectNoSidewaysScroll, expectWithinScreen, monthSlug, open, signIn } from "./helpers";

/** A chair site's public address in this test world. */
const at = (slug: string, pathname = "/") => `http://${slug}.localhost:${E2E_PORT}${pathname}`;

/** Every dashboard page must work on a phone. */

test("sign-in fits a phone", async ({ page }) => {
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test("the dashboard puts the page first and folds the sidebar behind a Menu button", async ({ page }) => {
  await signIn(page, "owner@e2e.test");
  await page.goto("/admin/sites");
  await expectNoSidewaysScroll(page);

  const nav = page.getByRole("navigation", { name: "Dashboard" });
  await expect(nav).toBeHidden();
  const title = await page.getByRole("heading", { level: 1 }).boundingBox();
  expect(title!.y, "the page title should be near the top").toBeLessThan(200);

  await page.getByRole("button", { name: "Menu" }).click();
  await expect(nav).toBeVisible();
  await expect(page.getByRole("button", { name: "Close menu" })).toHaveAttribute("aria-expanded", "true");
  await nav.getByRole("link", { name: "Chair outreach" }).click();
  await expect(page).toHaveURL(/\/admin\/outreach$/);
  await expect(nav).toBeHidden();
});

test("wide tables scroll inside their card, and switches are big enough to tap", async ({ page }) => {
  await signIn(page, "owner@e2e.test");
  await page.goto("/admin/sites");
  const scroller = page.locator(".t-scroll").first();
  const scrolls = await scroller.evaluate((el) => el.scrollWidth > el.clientWidth);
  expect(scrolls).toBe(true);
  await expectNoSidewaysScroll(page);

  const box = await page.getByRole("switch").first().boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(box!.height).toBeGreaterThanOrEqual(44);
});

/**
 * Profile & integrations, Team & access and Front page settings, on a
 * phone and at 390 pixels wide. Each works from the starting world, so it
 * passes whether or not the wide-screen tests ran first. The public front
 * pages and chair pages at these widths are checked at the end of their
 * own files, front-page.spec.ts and chair-page.spec.ts, which build what
 * they show.
 */
for (const width of [412, 390]) {
  test.describe(`at ${width} pixels wide`, () => {
    test.use({ viewport: { width, height: 844 } });

    test("Profile & integrations stacks into one column with nothing cut off", async ({ page }) => {
      await signIn(page, "alice@e2e.test");
      await open(page, "/dashboard/alpha/profile");
      await expect(page.getByRole("heading", { level: 1, name: "Profile & integrations" })).toBeVisible();
      await expectNoSidewaysScroll(page);

      // Fields sit one per line, and the integrations card comes after the three parts.
      const first = await page.getByLabel("First name").boundingBox();
      const last = await page.getByLabel("Last name").boundingBox();
      expect(last!.y).toBeGreaterThan(first!.y + first!.height - 1);
      const email = await page.locator("#email").boundingBox();
      const integrations = await page.locator("#integrations").boundingBox();
      expect(integrations!.y).toBeGreaterThan(email!.y);

      // The records table scrolls inside its card when "my own domain" is chosen.
      await page.getByRole("radio", { name: /Use my own domain/ }).click();
      await expect(page.getByRole("button", { name: "Check my domain" })).toBeVisible();
      await expectNoSidewaysScroll(page);

      for (const name of ["Save changes", "Upload a photo", "Check my domain"]) {
        const box = await page.getByRole("button", { name }).boundingBox();
        expect(box!.height, name).toBeGreaterThanOrEqual(44);
      }
      for (const radio of await page.getByRole("radio").all()) {
        expect((await radio.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
    });

    test("the parts of Profile & integrations are listed in the menu", async ({ page }) => {
      await signIn(page, "alice@e2e.test");
      await open(page, "/dashboard/alpha/profile");
      await page.getByRole("button", { name: "Menu" }).click();
      const nav = page.getByRole("navigation", { name: "Dashboard" });
      await nav.getByRole("link", { name: "Integrations", exact: true }).click();
      await expect(page).toHaveURL(/\/dashboard\/alpha\/profile#integrations$/);
      await expect(nav).toBeHidden();
    });

    test("Front page settings stacks, its table scrolls inside the card, and sections move by tapping", async ({ page }) => {
      await signIn(page, "dana@e2e.test");
      await open(page, "/dashboard/delta/front-page");
      await expect(page.getByRole("heading", { level: 1, name: "Front page" })).toBeVisible();
      await expectNoSidewaysScroll(page);

      // One column: the Template card comes after the cards of the main column.
      const sections = await page.locator("#sec-h").boundingBox();
      const template = await page.locator("#tpl-h").boundingBox();
      expect(template!.y).toBeGreaterThan(sections!.y);
      expect(Math.abs(template!.x - sections!.x)).toBeLessThan(2);
      const scroller = page.locator(".fp-table-scroll");
      expect(await scroller.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);

      // There is nothing to drag with on a phone, so each section has Up and Down buttons.
      const order = () => page.locator(".fp-sections li[data-section]").evaluateAll((items) => items.map((item) => (item as HTMLElement).dataset.section));
      // Whichever section is first: the tests of the front page leave delta's draft in their own order.
      const before = await order();
      const rowOf = (id: string | undefined) => page.locator(`.fp-sections li[data-section="${id}"]`);
      const down = rowOf(before[0]).getByRole("button", { name: / down$/ });
      await expect(down).toBeVisible();
      await expect(rowOf(before[0]).getByRole("button", { name: / up$/ })).toBeDisabled();
      expect((await down.boundingBox())!.width).toBeGreaterThanOrEqual(44);
      expect((await down.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await down.click();
      await expect.poll(order).toEqual([before[1], before[0], ...before.slice(2)]);
      await rowOf(before[0]).getByRole("button", { name: / up$/ }).click();
      await expect.poll(order).toEqual(before);
      await expect(page.locator(".fp-state")).toHaveAttribute("data-saving", "false");

      for (const name of ["Publish changes", "Upload logo (.png)", "Use default logo", "Add video", "Add feed", "Replace image", "Remove image", "None", "White", "Single chair", "2 columns"]) {
        const box = await page.getByRole("button", { name, exact: true }).boundingBox();
        expect(box!.height, name).toBeGreaterThanOrEqual(44);
      }
      expect((await page.getByRole("link", { name: "Preview" }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
      for (const toggle of await page.getByRole("switch").all()) {
        const box = await toggle.boundingBox();
        expect(box!.width).toBeGreaterThanOrEqual(44);
        expect(box!.height).toBeGreaterThanOrEqual(44);
      }
      for (const radio of await page.locator(".fp-template").all()) {
        expect((await radio.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
    });

    test("Team & access stacks, and its table scrolls inside the card", async ({ page }) => {
      await signIn(page, "alice@e2e.test");
      await open(page, "/dashboard/alpha/team");
      await expect(page.getByRole("heading", { level: 1, name: "Team & access" })).toBeVisible();
      await expectNoSidewaysScroll(page);
      const scroller = page.locator(".t-scroll").first();
      expect(await scroller.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);

      const send = await page.getByRole("button", { name: "Send invite" }).boundingBox();
      expect(send!.height).toBeGreaterThanOrEqual(44);
      const access = await page.getByRole("switch").first().boundingBox();
      expect(access!.width).toBeGreaterThanOrEqual(44);
      expect(access!.height).toBeGreaterThanOrEqual(44);
    });
  });
}

/**
 * Group meeting pages, the Guests & leads board and the CEO interview
 * form on a phone. They happen on "hotel" and make what they need, in order.
 */
test.describe("group meeting pages, the board and the interview form at 390 pixels wide", () => {
  test.describe.configure({ mode: "serial" });
  test.use({ viewport: { width: 390, height: 844 } });
  const dateIn = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

  test("the meeting page form stacks into one column, and a page is made and published from it", async ({ page }) => {
    await signIn(page, "hal@e2e.test");
    await open(page, "/dashboard/hotel/meetings/new");
    await expect(page.getByRole("heading", { level: 1, name: "New group meeting page" })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(page, ".ms-head-actions .btn, .ms .card, .ms-type, .ms .field, .ms-section, .ms-check, .ms-agenda-row, .ms .t-scroll");
    // One column: the types sit under one another, and the side cards come after the main ones.
    const types = await page.locator(".ms-type").evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().left)));
    expect(new Set(types).size).toBe(1);
    const sections = await page.locator('[aria-labelledby="s-h"]').boundingBox();
    const added = await page.locator(".ms-auto").boundingBox();
    expect(added!.y).toBeGreaterThan(sections!.y + sections!.height - 1);
    for (const control of await page.locator(".ms-head-actions .btn, .ms-sections .sw, .ms-type").all()) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }

    await page.getByLabel("Date").fill(dateIn(25));
    await page.getByLabel("Start time").fill("08:30");
    await page.getByLabel("Guest seats").fill("5");
    await page.locator("#u-slug").fill("phone-guest-day");
    await page.getByRole("button", { name: "Publish page" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Published. This is now what visitors see." })).toBeVisible();
    await expectNoSidewaysScroll(page);

    // "Replace a PDF" opens within the screen.
    await page.getByRole("button", { name: "Replace a PDF" }).click();
    const sheet = await page.getByRole("dialog").boundingBox();
    expect(sheet!.x).toBeGreaterThanOrEqual(0);
    expect(sheet!.x + sheet!.width).toBeLessThanOrEqual(390);
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();

    // The list: its table scrolls inside the card.
    await open(page, "/dashboard/hotel/meetings");
    await expectNoSidewaysScroll(page);
    expect(await page.locator(".t-scroll").first().evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
    await expectWithinScreen(page, ".ms .card, #tz-zone, .ml-zone .btn");
  });

  test("the public meeting page folds to one column with nothing cut off, and its form can be sent", async ({ page }) => {
    await page.setExtraHTTPHeaders({ "x-forwarded-for": "203.0.113.90" });
    await page.goto(at("hotel", "/meetings/phone-guest-day"));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Join us as a guest at our next Chief Executive group meeting");
    await page.waitForLoadState("networkidle");
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(
      page,
      ".mtg h1, .mtg h2, .mtg h3, .mtg p, .mtg-btn, .mtg-pill, .mtg-brand, .mtg-phone, .mtg-fact, .mtg-hosted, .mtg-form-card, .mtg-input, .mtg-consent, .mtg-card, .mtg-agenda li, .mtg-program, .mtg-foot",
    );
    // As drawn, the headline is set smaller on a narrow screen.
    expect(await page.locator(".mtg-h1").evaluate((element) => getComputedStyle(element).fontSize)).toBe("32px");
    // One column: the form under the meeting's details, the facts and the cards under one another.
    const hosted = await page.locator(".mtg-hosted").boundingBox();
    const form = await page.locator("#rsvp").boundingBox();
    expect(form!.y).toBeGreaterThan(hosted!.y + hosted!.height - 1);
    for (const selector of [".mtg-fact", ".mtg-card"]) {
      const lefts = await page.locator(selector).evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().left)));
      expect(new Set(lefts).size, selector).toBe(1);
    }
    for (const control of await page.locator(".mtg-btn, .mtg-phone, .mtg-input").all()) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    // "Request a seat" in the header brings the form into view.
    await page.locator(".mtg-header").getByRole("link", { name: "Request a seat" }).click();
    await expect(page.getByLabel("Full name")).toBeInViewport();

    await page.getByLabel("Full name").fill("Phoebe Phone");
    await page.getByLabel("Email").fill("phoebe@example.com");
    await page.getByLabel("Mobile phone").fill("(404) 555-0190");
    await page.getByLabel("Company").fill("Pocket Co");
    await page.getByLabel("Title").fill("Founder");
    await page.getByLabel("Number of employees").selectOption("1 to 10");
    await page.getByLabel("Annual revenue").selectOption("Under $1M");
    await page.getByLabel("I agree to be contacted about this meeting.").check();
    await page.getByRole("button", { name: "Request my seat" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Request received" })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(page, ".mtg-thanks h2, .mtg-thanks p, .mtg-thanks .mtg-btn");
  });

  test("the board stacks its stages, a card moves with its Move to control, and the person view fits", async ({ page }) => {
    await signIn(page, "hal@e2e.test");
    await open(page, "/dashboard/hotel/leads");
    await expect(page.getByRole("heading", { level: 1, name: "Guests & leads" })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(page, ".gl-head-actions .btn, .gl-filters .field, .gl-col, .gl-card, .gl-empty, .gl-stage-row, .gl-days, .gl .card, .gl-check");
    // One stage under another, each the full width.
    const columns = await page.locator(".gl-col").evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().left)));
    expect(new Set(columns).size).toBe(1);
    for (const control of await page.locator(".gl-head-actions .btn, .gl-stage-row .iconbtn, .gl-stage-handle, .gl-stage-row input").all()) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }

    // Without dragging: the Move to control on the card.
    const card = page.locator(".gl-card").filter({ has: page.locator(".gl-name", { hasText: "Phoebe Phone" }) });
    await expect(card.locator(".gl-source")).toHaveText("Group meeting page · Chief Executive");
    await page.getByRole("combobox", { name: "Move Phoebe Phone to stage" }).selectOption({ label: "Initial call" });
    const moved = page.locator(".gl-col").filter({ has: page.getByRole("heading", { level: 2, name: "Initial call", exact: true }) });
    await expect(moved.locator(".gl-name")).toContainText(["Phoebe Phone"]);
    await expect(page.locator(".gl")).toHaveAttribute("data-saving", "false");

    // The person view and the Add a person form open within the screen.
    await card.getByRole("link", { name: "Open Phoebe Phone" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { level: 2, name: "Phoebe Phone" })).toBeVisible();
    const sheet = await dialog.boundingBox();
    expect(sheet!.x).toBeGreaterThanOrEqual(0);
    expect(sheet!.x + sheet!.width).toBeLessThanOrEqual(390);
    await expectWithinScreen(page, ".gl-person .field, .gl-person .btn, .gl-facts dd, .gl-history li, .gl-seat");
    await expect(dialog.getByRole("switch", { name: "Seat confirmed for this meeting" })).toBeVisible();
    await dialog.getByRole("button", { name: "Close" }).click();
    await page.getByRole("button", { name: "Add a person" }).click();
    await expect(dialog.getByLabel("Full name")).toBeVisible();
    await expectWithinScreen(page, "dialog[open] .field, dialog[open] .btn");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expectNoSidewaysScroll(page);
  });

  test("the CEO interview form fits, with fields big enough to tap", async ({ page }) => {
    await page.goto(at("hotel", "/interview"));
    await expect(page.getByRole("heading", { level: 1, name: "Start with a 15-minute call" })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(page, ".sp h1, .sp p, .sp-brand, .iv-steps li, .iv-card, .iv-input, .iv-consent, .iv-button, .sp-foot");
    // One field under another.
    const fields = await page.locator(".iv-input").evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().left)));
    expect(new Set(fields).size).toBe(1);
    for (const control of await page.locator(".iv-input, .iv-button").all()) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
  });
});

/**
 * Speakers at 390 pixels wide, on "india": a speaker is made and
 * published from the phone, then the public pages and the speaker's own
 * page are read the way a phone shows them.
 */
test.describe("speakers at 390 pixels wide", () => {
  test.describe.configure({ mode: "serial" });
  test.use({ viewport: { width: 390, height: 844 } });

  test("the Speakers screen stacks into one column, and a speaker is made and published from it", async ({ page }) => {
    page.on("dialog", (dialog) => void dialog.accept());
    await signIn(page, "ivy@e2e.test");
    await open(page, "/dashboard/india/speakers");
    await page.getByRole("button", { name: "Add a speaker" }).click();
    const add = page.getByRole("dialog", { name: "Add a speaker" });
    await add.getByLabel("Speaker name").fill("Pat Phone");
    await add.getByRole("button", { name: "Add a speaker" }).click();
    await expect(page.getByRole("heading", { name: "Editing: Pat Phone" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(page, ".ss .card, .ss-head-actions .btn, .ss .field, .ss-row, .ss .t-scroll");
    // One column: the side cards come after the main ones.
    const details = await page.locator('[aria-labelledby="sd-h"]').boundingBox();
    const attached = await page.locator('[aria-labelledby="at-h"]').boundingBox();
    expect(attached!.y).toBeGreaterThan(details!.y + details!.height - 1);
    for (const control of await page.locator(".ss-head-actions .btn, .ss .sw").all()) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }

    await page.getByLabel("Title and company").fill("Chief Executive, Pocket Co");
    await page.getByRole("button", { name: "Add a talk" }).click();
    const talk = page.getByRole("dialog", { name: "Add a talk" });
    await expectWithinScreen(page, "dialog[open] .field, dialog[open] .btn");
    await talk.getByLabel("Talk title").fill("Leading from your phone");
    await talk.getByLabel("In one or two sentences").fill("Running a company on the move.");
    await talk.getByLabel("Takeaway 1").fill("Decide faster");
    await talk.getByRole("button", { name: "Add the talk" }).click();
    await page.getByRole("button", { name: "Attach to a meeting or event" }).click();
    const attach = page.getByRole("dialog", { name: "Attach to a meeting or event" });
    const options = await attach.getByLabel("Meeting").locator("option:not([disabled])").allTextContents();
    await attach.getByLabel("Meeting").selectOption({ label: options[0] });
    await attach.getByRole("button", { name: "Attach" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Attached." })).toBeVisible();
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Published. This is now what visitors see." })).toBeVisible();
    await page.getByRole("switch", { name: "Let the speaker add to this page" }).click();
    await page.getByLabel("Access code").fill("pocket-1");
    await page.getByRole("button", { name: "Set code" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Code saved." })).toBeVisible();
    await expectNoSidewaysScroll(page);
  });

  test("the speaker page and the Speakers page fold to one column with nothing cut off", async ({ page }) => {
    await page.goto(at("india", "/speakers/pat-phone"));
    await expect(page.getByRole("heading", { level: 1, name: "Pat Phone" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(page, ".spk h1, .spk h2, .spk h3, .spk p, .spk-btn, .spk-pill, .spk-brand, .spk-fact, .spk-form-card, .spk-input, .spk-consent, .spk-foot");
    expect(await page.locator(".spk-h1").evaluate((element) => getComputedStyle(element).fontSize)).toBe("34px");
    const fields = await page.locator(".spk-input").evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().left)));
    expect(new Set(fields).size).toBe(1);
    for (const control of await page.locator(".spk-btn, .spk-input, .spk-head-link").all()) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }

    await page.goto(at("india", "/speakers"));
    await expect(page.getByRole("heading", { level: 1, name: "Speakers" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    // Past speakers wait behind their button: it fits the screen too, and opens them.
    const past = page.getByRole("button", { name: "Check out our past speakers" });
    if ((await past.count()) > 0) {
      expect((await past.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await expectWithinScreen(page, ".spk-past-toggle-wrap .spk-btn");
      await past.click();
      await expect(page.locator('[data-section="past"]')).toBeVisible();
    }
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(page, ".spk h1, .spk h2, .spk-person, .spk-closing .spk-btn, .spk-foot");
    await expect(page.locator(".spk-person").first()).toBeVisible();
    const cards = await page.locator(".spk-person").evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().left)));
    expect(new Set(cards).size).toBe(1);
  });

  test("what a speaker sees fits a phone: the code, then their own page", async ({ page }) => {
    await page.setExtraHTTPHeaders({ "x-forwarded-for": "198.51.100.90" });
    await page.goto(at("india", "/speakers/pat-phone/edit"));
    await expect(page.getByRole("heading", { level: 1, name: "Enter your access code" })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(page, ".sa-bar, .sa-gate-card, #sk-code, .sa-continue");
    await page.getByLabel("Access code").fill("pocket-1");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Welcome, Pat" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(page, ".sa-page .card, .sa-page .field, .sa-head .btn, .sa-next li");
    for (const control of await page.locator(".sa-page .btn, .sa-page .field").all()) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
  });
});

/**
 * Events at 390 pixels wide, on "juliet": an event is made and published
 * from the phone, then its page is read and signed up for the way a phone
 * shows it, and its sign-ups are worked from the phone.
 */
test.describe("events at 390 pixels wide", () => {
  test.describe.configure({ mode: "serial" });
  test.use({ viewport: { width: 390, height: 844 } });
  const dateIn = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

  test("the event form stacks into one column, and an event is made and published from it", async ({ page }) => {
    await signIn(page, "jo@e2e.test");
    await open(page, "/dashboard/juliet/events/new");
    await expect(page.getByRole("heading", { level: 1, name: "New event" })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(page, ".es-head-actions .btn, .es .card, .es .field, .es-check, .es-mode, .es-section, .es .t-scroll");
    // One column: the side cards come after the main ones.
    const sessions = await page.locator('[aria-labelledby="se-h"]').boundingBox();
    const hosts = await page.locator('[aria-labelledby="ho-h"]').boundingBox();
    expect(hosts!.y).toBeGreaterThan(sessions!.y + sessions!.height - 1);
    for (const control of await page.locator(".es-head-actions .btn, .es .sw, .es .field").all()) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    // The sessions table scrolls inside its card.
    expect(await page.locator('[aria-labelledby="se-h"] .t-scroll').evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);

    await page.getByLabel("Event name").fill("Phone Forum");
    await page.getByLabel("Start date").fill(dateIn(45));
    await page.getByLabel("Start time").fill("09:00");
    await page.getByLabel("End time").fill("12:00");
    await page.getByLabel("Venue address or Zoom link").fill("Alpharetta Conference Center, 100 Main St");
    await page.getByLabel("Number of seats").fill("30");
    // The address follows the name and the month it starts.
    await expect(page.locator("#ua-slug")).toHaveValue(`phone-forum-${monthSlug(dateIn(45))}`);
    await page.getByRole("button", { name: "Add a session" }).click();
    const sheet = page.getByRole("dialog", { name: "Add a session" });
    await expectWithinScreen(page, "dialog[open] .field, dialog[open] .btn");
    await sheet.getByLabel("Session title").fill("Leading from your phone");
    await sheet.getByLabel("Speaker", { exact: true }).selectOption({ label: "Sam Speaker" });
    await sheet.getByRole("button", { name: "Add the session" }).click();
    await page.getByRole("button", { name: "Publish event" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Published. This is now what visitors see." })).toBeVisible();
    await expectNoSidewaysScroll(page);

    // The list: its table scrolls inside the card.
    await open(page, "/dashboard/juliet/events");
    await expectNoSidewaysScroll(page);
    expect(await page.locator(".t-scroll").first().evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  });

  test("the public event page folds to one column with nothing cut off, and its form can be sent", async ({ page }) => {
    await page.setExtraHTTPHeaders({ "x-forwarded-for": "203.0.113.95" });
    await page.goto(at("juliet", `/events/phone-forum-${monthSlug(dateIn(45))}`));
    await expect(page.getByRole("heading", { level: 1, name: "Phone Forum" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(
      page,
      ".evt h1, .evt h2, .evt h3, .evt p, .evt-btn, .evt-pill, .evt-brand, .evt-phone, .evt-chip, .evt-fact, .evt-hosted, .evt-form-card, .evt-input, .evt-consent, .evt-day, .evt-speaker, .evt-foot",
    );
    // As drawn, the name is set smaller on a narrow screen.
    expect(await page.locator(".evt-h1").evaluate((element) => getComputedStyle(element).fontSize)).toBe("32px");
    // One column: the form under the event's details, the facts and the cards under one another.
    const hosted = await page.locator(".evt-hosted").boundingBox();
    const form = await page.locator("#signup").boundingBox();
    expect(form!.y).toBeGreaterThan(hosted!.y + hosted!.height - 1);
    for (const selector of [".evt-fact", ".evt-input"]) {
      const lefts = await page.locator(selector).evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().left)));
      expect(new Set(lefts).size, selector).toBe(1);
    }
    for (const control of await page.locator(".evt-btn, .evt-phone, .evt-input, .evt-speaker-link").all()) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    // "Register" in the header brings the form into view.
    await page.locator(".evt-header").getByRole("link", { name: "Register" }).click();
    await expect(page.getByLabel("Full name")).toBeInViewport();

    await page.getByLabel("Full name").fill("Phoebe Phone");
    await page.getByLabel("Email").fill("phoebe@example.com");
    await page.getByLabel("Mobile phone").fill("(404) 555-0190");
    await page.getByLabel("Company").fill("Pocket Co");
    await page.getByLabel("Title").fill("Founder");
    await page.getByLabel("I am a").selectOption("Guest");
    await page.getByLabel("My group or chair").selectOption("I am not a member yet");
    await page.getByLabel("I agree to be contacted about this event.").check();
    await page.getByRole("button", { name: "Register" }).last().click();
    await expect(page.getByRole("heading", { level: 2, name: "You are registered" })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(page, ".evt-thanks h2, .evt-thanks p, .evt-thanks .evt-btn");
  });

  test("an event's sign-ups fit a phone, and a seat can be cancelled from it", async ({ page }) => {
    page.on("dialog", (dialog) => void dialog.accept());
    await signIn(page, "jo@e2e.test");
    await open(page, "/dashboard/juliet/events");
    await page.getByRole("link", { name: /^Sign-ups for Phone Forum/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Sign-ups for Phone Forum" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(page, ".es .card, .el-counts, .es .t-scroll");
    await page.getByRole("button", { name: "Cancel seat: Phoebe Phone" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Cancelled." })).toBeVisible();
  });
});

/**
 * Trusted Advisors at 390 pixels wide, on "mike": the public page and a
 * profile fold to one column with nothing cut off, and the chair's
 * screen, the advisor sign-in and the advisor's own dashboard fit a phone.
 */
test.describe("Trusted Advisors at 390 pixels wide", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the page and a profile fold to one column, and the introduction form can be sent", async ({ page }) => {
    await page.setExtraHTTPHeaders({ "x-forwarded-for": "203.0.113.96" });
    await page.goto(at("mike", "/trusted-advisors"));
    await expect(page.getByRole("heading", { level: 1, name: "Trusted Advisors" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(page, ".ta h1, .ta h2, .ta h3, .ta p, .ta-btn, .ta-pill, .ta-brand, .ta-chip, .ta-card, .ta-group-card, .ta-form-card, .ta-input, .ta-foot");
    // As drawn, the title is set smaller on a narrow screen, and the cards stack.
    expect(await page.locator(".ta-h1").evaluate((element) => getComputedStyle(element).fontSize)).toBe("34px");
    const lefts = await page.locator(".ta-card").evaluateAll((cards) => cards.map((card) => Math.round(card.getBoundingClientRect().left)));
    expect(new Set(lefts).size).toBe(1);
    for (const control of await page.locator(".ta-btn, .ta-chip, .ta-input, .ta-head-link").all()) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    await page.getByLabel("Full name").fill("Penny Phone");
    await page.getByLabel("Email", { exact: true }).fill("penny@phone.example");
    await page.getByLabel("What do you need help with?").fill("An accountant for a small firm.");
    await page.getByRole("button", { name: "Request an introduction" }).last().click();
    await expect(page.getByRole("heading", { name: "Request received" })).toBeVisible();
    await expectNoSidewaysScroll(page);

    for (const slug of ["ann-adams", "ben-brooks"]) {
      await page.goto(at("mike", `/trusted-advisors/${slug}`));
      await page.waitForLoadState("networkidle");
      await expectNoSidewaysScroll(page);
      await expectWithinScreen(page, ".ta h1, .ta h2, .ta h3, .ta p, .ta-btn, .ta-member-of, .ta-photo, .ta-referral, .ta-contact-row, .ta-form-card, .ta-input, .ta-foot");
      const photo = await page.locator(".ta-photo").boundingBox();
      const title = await page.locator(".ta-profile-h1").boundingBox();
      expect(photo!.y, "the photo comes under the name").toBeGreaterThan(title!.y);
    }
  });

  test("the chair's screen, an advisor open for editing, the advisor sign-in and the advisor's dashboard fit a phone", async ({ page, browser }) => {
    await signIn(page, "mia@e2e.test");
    await open(page, "/dashboard/mike/trusted-advisors");
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(page, ".page-head .btn, .dash-main .card, .dash-main .field:not(.t .field)");
    // The advisors table scrolls inside its card.
    expect(await page.locator(".as-table").evaluate((table) => table.parentElement!.scrollWidth > table.parentElement!.clientWidth)).toBe(true);
    await page.getByRole("link", { name: "Edit Ann Adams" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Ann Adams" })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(page, ".page-head .btn, .dash-main .card, .dash-main .field:not(.t .field)");

    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const advisor = await context.newPage();
    await advisor.goto("/advisor/sign-in?site=mike");
    await expect(advisor.getByRole("heading", { name: "Your Trusted Advisor profile" })).toBeVisible();
    await expectNoSidewaysScroll(advisor);
    await advisor.getByLabel("Email").fill("ann@e2e.test");
    await advisor.getByRole("button", { name: "Sign in" }).click();
    await advisor.waitForURL(/\/advisor\/mike$/);
    await expect(advisor.getByRole("heading", { level: 1, name: "My profile" })).toBeVisible();
    await expectNoSidewaysScroll(advisor);
    await expectWithinScreen(advisor, ".page-head .btn, .dash-main .card, .dash-main .field, .ap-status");
    // The advisor's own small navigation folds behind Menu.
    const nav = advisor.getByRole("navigation", { name: "Your profile" });
    await expect(nav).toBeHidden();
    await advisor.getByRole("button", { name: "Menu" }).click();
    await expect(nav.getByRole("link", { name: "My profile" })).toBeVisible();
    await expect(nav.getByRole("button", { name: "Sign out" })).toBeVisible();
    await context.close();
  });
});

test.describe("AI landing pages at 390 pixels wide", () => {
  test.describe.configure({ mode: "serial" });
  test.use({ viewport: { width: 390, height: 844 } });

  test("the Landing pages screen and the review screen stack into one column, and a page is made and published", async ({ page }) => {
    await signIn(page, "oli@e2e.test");
    await open(page, "/dashboard/oscar/landing-pages");
    await expect(page.getByRole("heading", { level: 1, name: "Landing pages" })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(page, ".lp .card, .lp .field, .lp-lock, .lp-provider");
    // One column: the AI connection card comes after the generate card.
    const generate = await page.locator('[aria-labelledby="gen-h"]').boundingBox();
    const connection = await page.locator('[aria-labelledby="ai-h"]').boundingBox();
    expect(connection!.y).toBeGreaterThan(generate!.y);

    await page.getByLabel("Anthropic API key").fill("sk-ant-e2e-key-for-the-phone-0001");
    await page.getByRole("button", { name: "Connect" }).first().click();
    await expect(page.locator('[data-provider="anthropic"] .lp-pill')).toHaveText("Connected");
    await page.getByLabel("Industry").fill("Logistics");
    await page.getByLabel("Local area").fill("Buckhead");
    // The questions the AI asks first open under the form, one under another.
    await page.getByRole("button", { name: "Ask me a few questions first" }).click();
    await expect(page.getByRole("group", { name: "A few questions before the draft" }).locator("label")).toHaveCount(4);
    await page.getByLabel("What kinds of companies are already in the group?").fill("Carriers and warehouse operators.");
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(page, ".lp-ask .btn, .lp-ask-note, .lp-questions, .lp-questions .field, .lp-questions label");
    for (const control of await page.locator(".lp .field, .lp-gen-actions .btn, .lp-ask .btn").all()) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    await page.getByRole("button", { name: "Generate draft" }).click();
    await page.waitForURL(/\/dashboard\/oscar\/landing-pages\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { level: 1, name: "Review landing page" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(page, ".lp-head-actions .btn, .lp .card, .lp .field, .lp-section, .lp-row, .lp-note-actions .btn, .lp-facts dd, .lp-answers dd");
    await expect(page.locator(".lp-answers dd")).toHaveText(["Carriers and warehouse operators."]);
    for (const control of await page.locator(".lp-head-actions .btn, .lp-sections .sw, .lp-row .iconbtn, .lp-note-actions .btn").all()) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    await page.getByRole("button", { name: "Publish page" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Published. This is now what visitors see." })).toBeVisible();
    await expectNoSidewaysScroll(page);

    // The list: each page is a card as wide as the screen allows, so nothing scrolls sideways (landing-list.spec.ts).
    await open(page, "/dashboard/oscar/landing-pages");
    await expect(page.locator('#your-pages tr[data-page="logistics-buckhead"] .pill')).toHaveText("Published");
    expect(await page.locator("#your-pages .ll-wrap").evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await expectWithinScreen(page, "#your-pages tr[data-page], #your-pages .btn");
    await expectNoSidewaysScroll(page);
  });

  test("the public landing page, on a Midnight site, folds to one column with nothing cut off", async ({ page }) => {
    await page.goto(at("oscar", "/for/logistics-buckhead"));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("A confidential peer group for Buckhead logistics CEOs");
    await page.waitForLoadState("networkidle");
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(
      page,
      ".lpg h1, .lpg h2, .lpg h3, .lpg p, .lpg-btn, .lpg-pill, .lpg-brand, .lpg-phone, .lpg-card, .lpg-steps li, .lpg-box, .lpg-program, .lpg-chair, .lpg-video, .lpg-town, .lpg-faq, .lpg-foot",
    );
    // As drawn, the headline is set smaller on a narrow screen.
    expect(await page.locator(".lpg-h1").evaluate((element) => getComputedStyle(element).fontSize)).toBe("32px");
    // One column: the card under the headline, the challenges and the videos under one another.
    const lead = await page.locator(".lpg-hero-buttons").boundingBox();
    const card = await page.locator("#interview").boundingBox();
    expect(card!.y).toBeGreaterThan(lead!.y + lead!.height - 1);
    for (const selector of [".lpg-box", ".lpg-video"]) {
      const lefts = await page.locator(selector).evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().left)));
      expect(new Set(lefts).size, selector).toBe(1);
    }
    for (const control of await page.locator(".lpg-btn, .lpg-phone").all()) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    await expectAccessible(page);
  });
});

test.describe("Add-ons and Chair outreach at 390 pixels wide", () => {
  test.describe.configure({ mode: "serial" });
  test.use({ viewport: { width: 390, height: 844 } });

  test("the Add-ons page stacks its cards into one column", async ({ page }) => {
    await signIn(page, "alice@e2e.test");
    await open(page, "/dashboard/alpha/add-ons");
    await expect(page.getByRole("heading", { level: 1, name: "Add-ons" })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(page, ".ao-card, .ao-card .btn, .ao-name, .ao-desc");
    const lefts = await page.locator(".ao-card").evaluateAll((cards) => cards.map((card) => Math.round(card.getBoundingClientRect().left)));
    expect(new Set(lefts).size).toBe(1);
    for (const button of await page.locator(".ao-card .btn").all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  });

  test("Chair outreach folds to one column, and its links open pages that fit a phone", async ({ page, browser }) => {
    await signIn(page, "owner@e2e.test");
    await open(page, "/admin/outreach");
    await expect(page.getByRole("heading", { level: 1, name: "Chair outreach" })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(page, ".co-stage, .co-message, .co-msg, .co-kind, .co-brand-info, .co-who, .co-preview, .co-proposed");
    // The chairs table scrolls inside its card.
    expect(await page.locator(".co-chairs .t-scroll").evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
    for (const control of await page.locator(".co-kind, #message .btn, .co-brand .sw, .co-who").all()) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    }

    // An invitation that carries all three links.
    await page.getByLabel("Chairs to invite").fill("phone@prospect.test");
    const body = page.getByRole("textbox", { name: "Message", exact: true });
    await body.fill(`${await body.inputValue()}\n\nOr tell me what you think: [Feedback form link]`);
    await page.getByRole("button", { name: "Review and send" }).click();
    const review = page.getByRole("dialog", { name: "Review and send" });
    await expect(review).toContainText("goes to 1 chair");
    await expectNoSidewaysScroll(page);
    await review.getByRole("button", { name: "Send to 1 chair" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Sent to 1 chair." })).toBeVisible();

    const sent = (await (await page.request.get("/api/test-services")).json()) as { sent: { to: string; text?: string }[] };
    const text = sent.sent.filter((mail) => mail.to === "phone@prospect.test").at(-1)?.text ?? "";
    const chair = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    for (const purpose of ["join", "feedback", "unsubscribe"]) {
      const link = text.match(new RegExp(`http://localhost:${E2E_PORT}/outreach/${purpose}/[A-Za-z0-9_-]+`))?.[0];
      expect(link, purpose).toBeTruthy();
      await chair.goto(link!);
      await expect(chair.locator(".auth-card h2")).toBeVisible();
      await expectNoSidewaysScroll(chair);
      await expectWithinScreen(chair, ".auth-card, .auth-card input:not([name=website]), .auth-card textarea, .auth-submit");
      await expectAccessible(chair);
    }
    await chair.context().close();
  });
});

/**
 * Get started, a new chair's guided set-up, at 390 pixels wide. It works
 * on a site of its own, omega (chair opal), made in global-setup.ts, so it
 * passes whether or not the wide-screen tests of get-started.spec.ts ran
 * first. every-page.spec.ts scans every step at this width; this takes a
 * chair through the first two.
 */
test.describe("Get started at 390 pixels wide", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("a new chair goes through About you and Your groups with nothing cut off", async ({ page }) => {
    await signIn(page, "opal@e2e.test");
    await expect(page).toHaveURL(/\/dashboard\/omega\/get-started$/);
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { level: 1, name: "Get started" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "About you" })).toBeVisible();
    await expect(page.locator(".gs-count")).toHaveText("Step 1 of 5");
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(page, ".page-head .btn, .gs-form .field, .gs-photo-row .btn, .gs-actions .btn, .gs-actions a, .gs-steps li, .gs-bar");

    // The menu is folded away, with Get started first in it.
    const nav = page.getByRole("navigation", { name: "Dashboard" });
    await expect(nav).toBeHidden();
    await page.getByRole("button", { name: "Menu" }).click();
    await expect(nav.locator("a:not(.nav-part)").first()).toHaveText("Get started");
    await page.getByRole("button", { name: "Close menu" }).click();
    await expect(nav).toBeHidden();

    // One field per line, the step before the list of steps, and buttons big enough to tap.
    const first = await page.getByLabel("First name").boundingBox();
    const last = await page.getByLabel("Last name").boundingBox();
    expect(last!.y).toBeGreaterThan(first!.y + first!.height - 1);
    const step = await page.getByRole("heading", { level: 2, name: "About you" }).boundingBox();
    const list = await page.getByRole("heading", { level: 2, name: "Your steps" }).boundingBox();
    expect(list!.y).toBeGreaterThan(step!.y);
    for (const control of await page.locator(".page-head .btn, .gs-photo-row .btn, .gs-actions .btn, .gs-actions a, .gs-step-link").all()) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }

    // A refused save fits too. The button is a long way below the first field on a phone,
    // so the field that needs an answer is brought back into view with its message.
    await page.getByRole("button", { name: "Save and continue" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Nothing was saved yet. Check the fields marked below." })).toBeVisible();
    await expect(page.getByLabel("First name")).toBeFocused();
    await expect(page.getByText("Enter your first name.")).toBeInViewport();
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(page, ".gs-form .notice, .gs-form .form-error");

    await page.getByLabel("First name").fill("Opal");
    await page.getByLabel("Last name").fill("Chair");
    await page.getByLabel("LinkedIn link").fill("https://www.linkedin.com/in/opal-chair-with-a-long-address-that-must-not-widen-the-page-example");
    await page.getByRole("button", { name: "Save and continue" }).click();
    await page.waitForURL(/\/dashboard\/omega\/get-started\?step=groups$/);
    await page.waitForLoadState("networkidle");

    await expect(page.getByRole("heading", { level: 2, name: "Your groups" })).toBeVisible();
    await expect(page.locator(".gs-count")).toHaveText("Step 2 of 5");
    await expect(page.getByText("1 of 5 done", { exact: true })).toBeVisible();
    await expectNoSidewaysScroll(page);
    const card = page.locator("section.gs-item");
    await card.nth(0).getByLabel("Group name").fill("Omega Chief Executives of Greater Metropolitan Atlanta and North Georgia");
    await card.nth(0).getByLabel("Who this group is for and when it meets").fill("Chief executives of companies with $5M or more in revenue. Second Tuesday of each month.");
    await page.getByRole("button", { name: "Add another group" }).click();
    await card.nth(1).getByLabel("Group name").fill("Omega Peer Circle");
    await card.nth(1).getByLabel("Type", { exact: true }).selectOption({ label: "Another type" });
    await card.nth(1).getByLabel("Type name").fill("Peer circle");
    await expect(card).toHaveCount(2);
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(page, "section.gs-item, section.gs-item .field, section.gs-item .btn, .gs-add .btn, .gs-actions .btn, .gs-actions a");
    // Name and type sit one above the other.
    const name = await card.nth(0).getByLabel("Group name").boundingBox();
    const kind = await card.nth(0).getByLabel("Type", { exact: true }).boundingBox();
    expect(kind!.y).toBeGreaterThan(name!.y + name!.height - 1);
    await expectAccessible(page);

    await page.getByRole("button", { name: "Save and continue" }).click();
    await page.waitForURL(/\/dashboard\/omega\/get-started\?step=logistics$/);
    await expect(page.getByRole("heading", { level: 2, name: "When and where you meet" })).toBeVisible();
    await expect(page.getByText("2 of 5 done", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Next meeting date for Omega Peer Circle")).toBeVisible();
    await expectNoSidewaysScroll(page);
  });
});
