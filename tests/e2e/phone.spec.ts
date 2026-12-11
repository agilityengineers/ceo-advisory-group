import { expect, test, type Page } from "@playwright/test";
import { E2E_PORT } from "../../playwright.config";
import { expectAccessible, expectNoSidewaysScroll, open, signIn } from "./helpers";

/** A chair site's public address in this test world. */
const at = (slug: string, pathname = "/") => `http://${slug}.localhost:${E2E_PORT}${pathname}`;

/**
 * Every one of these is fully on the screen: nothing hangs off either
 * edge, where a template that hides its overflow would silently cut it.
 */
async function expectWithinScreen(page: Page, selector: string) {
  const width = page.viewportSize()!.width;
  const boxes = await page.locator(selector).evaluateAll((elements) =>
    elements
      .filter((element) => (element as HTMLElement).offsetParent !== null)
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left, right: rect.right, what: element.tagName + "." + element.className };
      }),
  );
  expect(boxes.length, `nothing matched ${selector}`).toBeGreaterThan(0);
  for (const box of boxes) {
    expect(box.left, `${box.what} starts off screen`).toBeGreaterThanOrEqual(-1);
    expect(box.right, `${box.what} ends off screen`).toBeLessThanOrEqual(width + 1);
  }
}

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
 * Profile & integrations, Team & access and the front page, on a phone
 * and at 390 pixels wide. These run after the desktop tests, so alpha
 * already has a domain, a connected service and an invited assistant to
 * show, delta has a published Midnight page and a Modern draft, and echo
 * has both chairs' pages live.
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

    test("the Classic front page folds to one column with nothing cut off", async ({ page }) => {
      await page.goto(at("clarence"));
      await expect(page.getByRole("heading", { level: 1, name: "CEO Advisory Group" })).toBeVisible();
      await expectNoSidewaysScroll(page);
      await expectWithinScreen(page, ".cl h1, .cl h2, .cl h3, .cl p, .cl img, .cl-cta, .cl-frame, .cl-post, .cl-hero-phone, .cl-quote, .cl-foot");

      // One column: the booking button sits under the chair's words, and the posts under one another.
      const bio = await page.locator(".cl-hero-bio").boundingBox();
      const button = await page.locator(".cl-cta-hero").boundingBox();
      expect(button!.y).toBeGreaterThan(bio!.y + bio!.height - 1);
      const posts = await page.locator(".cl-post").evaluateAll((items) => items.map((item) => item.getBoundingClientRect().left));
      expect(new Set(posts.map((left) => Math.round(left))).size).toBe(1);
      const videos = await page.locator(".cl-three .cl-frame").evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().left)));
      expect(new Set(videos).size).toBe(1);

      // The smaller pages fit too. (The booking page is checked in the preview: here it sends visitors on to the booking link.)
      for (const pathname of ["/contact", "/terms", "/privacy"]) {
        await page.goto(at("clarence", pathname));
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expectNoSidewaysScroll(page);
        await expectWithinScreen(page, ".sp h1, .sp p, .sp-brand, .sp-foot");
      }
    });

    test("the Midnight front page folds to one column, with buttons big enough to tap", async ({ page }) => {
      await page.goto(at("delta"));
      await expect(page.locator(".mo")).toHaveAttribute("data-template", "midnight");
      await expectNoSidewaysScroll(page);
      await expectWithinScreen(page, ".mo h1, .mo h2, .mo h3, .mo p, .mo img, .mo-btn, .mo-trust, .mo-member, .mo-post, .mo-meeting-box, .mo-video-frame, .mo-foot");
      // The menu of page parts is for wide screens; the phone and booking button stay.
      await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
      await expect(page.locator(".mo-header").getByRole("link", { name: "Book a CEO Interview" })).toBeVisible();
      for (const button of await page.locator(".mo-btn, .mo-head-phone, .mo-meeting-phone, .mo-post-more").all()) {
        expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      const cards = await page.locator(".mo-member").evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().left)));
      expect(new Set(cards).size).toBe(1);
    });

    test("the Modern front page with co-chairs fits, in the preview of the draft", async ({ page }) => {
      await signIn(page, "dana@e2e.test");
      await open(page, "/dashboard/delta/front-page");
      const coChairs = page.getByRole("group", { name: "Chairs" }).getByRole("button", { name: "Co-chairs" });
      await coChairs.click();
      await expect(coChairs).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator(".fp-state")).toHaveAttribute("data-saving", "false");

      await page.goto("/preview/delta");
      await expect(page.locator(".mo")).toHaveAttribute("data-template", "modern");
      await expect(page.locator(".mo")).toHaveAttribute("data-co", "true");
      await expect(page.getByText("Preview of your draft.")).toBeVisible();
      await expectNoSidewaysScroll(page);
      await expectWithinScreen(page, ".preview-bar, .mo h1, .mo h2, .mo h3, .mo p, .mo img, .mo-btn, .mo-bubbles, .mo-who, .mo-chair, .mo-closing-who, .mo-foot");
      const cards = await page.locator(".mo-chair").evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().left)));
      expect(new Set(cards).size).toBe(1);

      await page.goto("/preview/delta/interview");
      await expect(page.getByRole("heading", { level: 1, name: "Start with a 15-minute call" })).toBeVisible();
      await expectNoSidewaysScroll(page);
      await expectWithinScreen(page, ".preview-bar, .sp h1, .sp p, .sp-brand, .sp-foot, .iv-steps li, .iv-card, .iv-input, .iv-button");

      await open(page, "/dashboard/delta/front-page");
      await page.getByRole("group", { name: "Chairs" }).getByRole("button", { name: "Single chair" }).click();
      await expect(page.locator(".fp-state")).toHaveAttribute("data-saving", "false");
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
      const before = await order();
      const down = page.getByRole("button", { name: "Move Vistage bar down" });
      await expect(down).toBeVisible();
      await expect(page.getByRole("button", { name: "Move Vistage bar up" })).toBeDisabled();
      expect((await down.boundingBox())!.width).toBeGreaterThanOrEqual(44);
      expect((await down.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await down.click();
      await expect.poll(order).toEqual([before[1], before[0], ...before.slice(2)]);
      await page.getByRole("button", { name: "Move Vistage bar up" }).click();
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

    test("the Chair page screen stacks into one column, and its group form fits", async ({ page }) => {
      await signIn(page, "erin@e2e.test");
      await open(page, "/dashboard/echo/chair-page");
      await expect(page.getByRole("heading", { level: 1, name: "Chair page" })).toBeVisible();
      await expectNoSidewaysScroll(page);

      // One column: the two choices, the fields and the cards sit under one another.
      const own = await page.getByRole("radio", { name: /^A page on my own site/ }).boundingBox();
      const vistage = await page.getByRole("radio", { name: /^The page Vistage provides/ }).boundingBox();
      expect(vistage!.y).toBeGreaterThan(own!.y + own!.height - 1);
      const name = await page.getByLabel("Name", { exact: true }).boundingBox();
      const city = await page.getByLabel("City and state").boundingBox();
      expect(city!.y).toBeGreaterThan(name!.y + name!.height - 1);
      const groups = await page.locator("#gp-h").boundingBox();
      const address = await page.locator("#pa-h").boundingBox();
      expect(address!.y).toBeGreaterThan(groups!.y);
      expect(Math.abs(address!.x - groups!.x)).toBeLessThan(2);
      // The groups table scrolls inside its card.
      expect(await page.locator(".cp .t-scroll").evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);

      for (const button of ["Save", "Upload a photo", "Add a line", "Add a group", "Edit Advisors 7", "Remove Advisors 7"]) {
        const box = await page.getByRole("button", { name: button, exact: true }).boundingBox();
        expect(box!.height, button).toBeGreaterThanOrEqual(44);
        expect(box!.width, button).toBeGreaterThanOrEqual(44);
      }
      expect((await page.getByRole("link", { name: "Preview page" }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
      for (const control of [...(await page.getByRole("switch").all()), ...(await page.getByRole("radio").all()), ...(await page.locator(".cp .field").all())]) {
        const box = await control.boundingBox();
        expect(box!.width).toBeGreaterThanOrEqual(44);
        expect(box!.height).toBeGreaterThanOrEqual(44);
      }

      // The group form opens within the screen.
      await page.getByRole("button", { name: "Add a group" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByLabel("Group name")).toBeVisible();
      const sheet = await dialog.boundingBox();
      expect(sheet!.x).toBeGreaterThanOrEqual(0);
      expect(sheet!.x + sheet!.width).toBeLessThanOrEqual(width);
      await expectNoSidewaysScroll(page);
      await dialog.getByRole("button", { name: "Cancel" }).click();

      // The other choice.
      await page.getByRole("radio", { name: /^The page Vistage provides/ }).click();
      await expect(page.getByLabel("Link to the page Vistage provides for you")).toBeVisible();
      await expectNoSidewaysScroll(page);
      await expectWithinScreen(page, ".cp-vistage, .cp-vistage .field, .cp-used li");
    });

    test("the chair page folds to one column with nothing cut off", async ({ page }) => {
      await page.goto(at("echo", "/chair/erin-chair"));
      await expect(page.getByRole("heading", { level: 1, name: "Erin Chair" })).toBeVisible();
      await expectNoSidewaysScroll(page);
      await expectWithinScreen(
        page,
        ".chp h1, .chp h2, .chp h3, .chp p, .chp li, .chp img, .chp-btn, .chp-eyebrow, .chp-phone, .chp-brand, .chp-photo, .chp-experience, .chp-group, .chp-video, .chp-wrap-quote, .chp-foot",
      );

      // One column: the photo under the words, the experience under the story, the groups under one another.
      const buttons = await page.locator(".chp-buttons").boundingBox();
      const photo = await page.locator(".chp-photo").boundingBox();
      expect(photo!.y).toBeGreaterThan(buttons!.y + buttons!.height - 1);
      const story = await page.locator(".chp-story").boundingBox();
      const experience = await page.locator(".chp-experience").boundingBox();
      expect(experience!.y).toBeGreaterThan(story!.y + story!.height - 1);
      const cards = await page.locator(".chp-group").evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().left)));
      expect(cards).toHaveLength(3);
      expect(new Set(cards).size).toBe(1);
      // As drawn, the name is set smaller on a narrow screen.
      expect(await page.locator(".chp-h1").evaluate((element) => getComputedStyle(element).fontSize)).toBe("34px");

      for (const button of await page.locator(".chp-btn, .chp-phone").all()) {
        expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      // The top button brings the booking section into view.
      await page.locator(".chp-buttons").getByRole("link", { name: "Book a CEO interview" }).click();
      await expect(page.locator("#next").getByRole("link", { name: "Book a CEO interview" })).toBeInViewport();

      // A page with little on it, and the front page that links to both.
      await page.goto(at("echo", "/chair/eli"));
      await expect(page.getByRole("heading", { level: 1, name: "Eli Cochair" })).toBeVisible();
      await expectNoSidewaysScroll(page);
      await expectWithinScreen(page, ".chp h1, .chp h2, .chp h3, .chp p, .chp-btn, .chp-group, .chp-foot");
      await page.goto(at("echo"));
      await expect(page.locator(".mo-who-name a.chair-link")).toHaveCount(2);
      await expectNoSidewaysScroll(page);
      await expectWithinScreen(page, ".mo-who, .mo-who-name, .mo-chair");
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
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(page, ".spk h1, .spk h2, .spk-person, .spk-closing .spk-btn, .spk-foot");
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
    await page.goto(at("juliet", "/events/phone-forum"));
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
    for (const control of await page.locator(".lp .field, .lp-gen-actions .btn").all()) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    await page.getByRole("button", { name: "Generate draft" }).click();
    await page.waitForURL(/\/dashboard\/oscar\/landing-pages\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { level: 1, name: "Review landing page" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(page, ".lp-head-actions .btn, .lp .card, .lp .field, .lp-section, .lp-row");
    for (const control of await page.locator(".lp-head-actions .btn, .lp-sections .sw, .lp-row .iconbtn").all()) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    await page.getByRole("button", { name: "Publish page" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Published. This is now what visitors see." })).toBeVisible();
    await expectNoSidewaysScroll(page);

    // The list: its table scrolls inside the card.
    await open(page, "/dashboard/oscar/landing-pages");
    expect(await page.locator(".t-scroll").first().evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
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
