import { expect, test } from "@playwright/test";
import { expectNoSidewaysScroll, open, signIn } from "./helpers";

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
 * Profile & integrations and Team & access, on a phone and at 390 pixels
 * wide. These run after the desktop tests, so alpha already has a domain,
 * a connected service and an invited assistant to show.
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
