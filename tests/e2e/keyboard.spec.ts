import { expect, test, type Locator, type Page } from "@playwright/test";
import { E2E_PORT } from "../../playwright.config";
import { e2eDb, open, signIn } from "./helpers";

/**
 * The keyboard, everywhere a mouse is not needed: every kind of dialog,
 * the Move to control that stands in for dragging, and the switches. And
 * motion stays still for a person who has asked for less of it.
 *
 * Works on zulu (every-page-world.ts) and leaves it as it found it.
 */

/** True while focus is inside the open dialog, or has left the page for the browser's own controls. */
const focusIsHeld = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement;
    return !active || active === document.body || Boolean(active.closest("dialog[open]"));
  });

/**
 * Opens a dialog from the keyboard and checks it as a keyboard user meets it:
 * focus moves in, Tab never reaches the page behind, Escape closes it, and
 * focus returns to what opened it.
 */
async function expectKeyboardDialog(page: Page, opener: Locator, name: string | RegExp) {
  await opener.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name });
  await expect(dialog).toBeVisible();
  await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest("dialog[open]"))), "focus moves into the dialog").toBe(true);
  for (let i = 0; i < 30; i += 1) {
    await page.keyboard.press("Tab");
    expect(await focusIsHeld(page), `Tab ${i + 1} stays in the dialog`).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener, "focus returns to what opened the dialog").toBeFocused();
}

test.describe("dialogs, from the keyboard", () => {
  test("Add a group, on the Chair page screen", async ({ page }) => {
    await signIn(page, "zed@e2e.test");
    await open(page, "/dashboard/zulu/chair-page");
    await expectKeyboardDialog(page, page.getByRole("button", { name: "Add a group" }), "Add a group");
  });

  test("Replace a PDF, on a group meeting page", async ({ page }) => {
    const { rows } = await e2eDb().query(`select m.id from meeting_pages m join sites s on s.id = m.site_id where s.slug = 'zulu' and m.slug = 'zulu-coming'`);
    await signIn(page, "zed@e2e.test");
    await open(page, `/dashboard/zulu/meetings/${rows[0].id}`);
    await expectKeyboardDialog(page, page.getByRole("button", { name: "Replace a PDF" }), /PDF/);
  });

  test("Add a person and a person's own view, on the board", async ({ page }) => {
    await signIn(page, "zed@e2e.test");
    await open(page, "/dashboard/zulu/leads");
    await expectKeyboardDialog(page, page.getByRole("button", { name: "Add a person" }), "Add a person");
    await expectKeyboardDialog(page, page.getByRole("link", { name: "Open Gina Guest" }), "Gina Guest");
  });

  test("Add a speaker, the sheet the speaker, event and advisor screens share", async ({ page }) => {
    await signIn(page, "zed@e2e.test");
    await open(page, "/dashboard/zulu/speakers");
    await expectKeyboardDialog(page, page.getByRole("button", { name: "Add a speaker" }), "Add a speaker");
  });

  test("Add a chair site, and Chair outreach's own sheet", async ({ page }) => {
    await signIn(page, "owner@e2e.test");
    await open(page, "/admin/sites");
    await expectKeyboardDialog(page, page.getByRole("button", { name: "Add a chair site" }), "Add a chair site");
    await open(page, "/admin/outreach");
    await expectKeyboardDialog(page, page.getByRole("button", { name: "Add a chair", exact: true }), "Add a chair");
  });
});

test("the Move to control moves a card from the keyboard, as dragging would", async ({ page }) => {
  await signIn(page, "zed@e2e.test");
  await open(page, "/dashboard/zulu/leads");
  const column = (stage: string) => page.locator(".gl-col").filter({ has: page.getByRole("heading", { level: 2, name: stage, exact: true }) });
  const move = page.getByRole("combobox", { name: "Move Gina Guest to stage" });
  await expect(column("New request").locator(".gl-name")).toContainText(["Gina Guest"]);

  await move.focus();
  await page.keyboard.press("ArrowDown");
  await expect(column("Initial call").locator(".gl-name")).toContainText(["Gina Guest"]);
  await expect(page.locator(".gl")).toHaveAttribute("data-saving", "false");
  await expect(page.getByRole("status").filter({ hasText: "Moved to Initial call." })).toBeVisible();

  // And back, so the board is as it was.
  await page.getByRole("combobox", { name: "Move Gina Guest to stage" }).focus();
  await page.keyboard.press("ArrowUp");
  await expect(column("New request").locator(".gl-name")).toContainText(["Gina Guest"]);
  await expect(page.locator(".gl")).toHaveAttribute("data-saving", "false");
});

test("a switch turns with Space and with Enter, and says where it stands", async ({ page }) => {
  await signIn(page, "zed@e2e.test");
  await open(page, "/dashboard/zulu/chair-page");
  const option = page.getByRole("switch").first();
  const before = await option.getAttribute("aria-checked");
  const other = before === "true" ? "false" : "true";
  await option.focus();
  await page.keyboard.press("Space");
  await expect(option).toHaveAttribute("aria-checked", other);
  await page.keyboard.press("Enter");
  await expect(option).toHaveAttribute("aria-checked", before!);
  await expect(option).toBeFocused();
});

test("motion stays still for a person who asks for less of it", async ({ browser }) => {
  const moving = await (await browser.newContext()).newPage();
  const still = await (await browser.newContext({ reducedMotion: "reduce" })).newPage();
  for (const page of [moving, still]) await page.goto(`http://zulu.localhost:${E2E_PORT}/`);
  const motion = (page: Page) =>
    page.evaluate(() => {
      const durations = [...document.querySelectorAll("*")].map((element) => {
        const style = getComputedStyle(element);
        return Math.max(...[style.transitionDuration, style.animationDuration].flatMap((value) => value.split(",")).map((value) => parseFloat(value) || 0));
      });
      return { longest: Math.max(...durations), scroll: getComputedStyle(document.documentElement).scrollBehavior };
    });
  // The page does move for everyone else, so the rule has something to stop.
  expect((await motion(moving)).longest).toBeGreaterThan(0);
  expect(await motion(still)).toEqual({ longest: 0, scroll: "auto" });
  await moving.context().close();
  await still.context().close();
});
