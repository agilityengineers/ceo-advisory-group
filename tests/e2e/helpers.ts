import { expect, type Page } from "@playwright/test";

/** Signs in through the test sign-in as the given email address. */
export async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"));
}

export async function expectNotFound(page: Page, path: string) {
  const response = await page.goto(path);
  expect(response?.status(), `${path} should be "not found"`).toBe(404);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
}

export function sidebarLinks(page: Page) {
  return page.getByRole("navigation", { name: "Dashboard" }).getByRole("link").allTextContents();
}
