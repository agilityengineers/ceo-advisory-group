import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

/** Every dashboard page must work on a phone. */

async function expectNoSidewaysScroll(page: import("@playwright/test").Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, "the page itself must not scroll sideways").toBeLessThanOrEqual(1);
}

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
