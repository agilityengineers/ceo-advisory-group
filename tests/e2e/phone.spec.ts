import { expect, test, type Page } from "@playwright/test";
import { E2E_PORT } from "../../playwright.config";
import { expectNoSidewaysScroll, open, signIn } from "./helpers";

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
