import { expect, test } from "@playwright/test";
import { E2E_ENV } from "../../playwright.config";
import { expectNotFound, sidebarLinks, signIn } from "./helpers";

/**
 * Who can reach what. Every check here goes to the server by address,
 * because hiding a link is not access control.
 */

test("a signed-out visitor is sent to sign in", async ({ page }) => {
  for (const path of ["/dashboard", "/admin/sites", "/dashboard/alpha/profile"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/sign-in$/);
  }
});

test("a chair lands on Profile & integrations and sees only what is switched on", async ({ page }) => {
  await signIn(page, "alice@e2e.test");
  await expect(page).toHaveURL(/\/dashboard\/alpha\/profile$/);
  await expect(page.getByRole("heading", { level: 1, name: "Profile & integrations" })).toBeVisible();

  // Events and Landing pages start off for a new site; there is no super admin group.
  expect(await sidebarLinks(page)).toEqual([
    "Profile & integrations",
    "Front page",
    "Chair page",
    "Team & access",
    "Group meeting pages",
    "Speakers",
    "Guests & leads",
    "Trusted Advisors",
    "Add-ons",
  ]);
  await expect(page.getByText("Signed in as")).toContainText("Chair");
});

test("a chair cannot open another site, a switched-off feature or the super admin screens", async ({ page }) => {
  await signIn(page, "alice@e2e.test");
  await expectNotFound(page, "/dashboard/bravo/profile");
  await expectNotFound(page, "/dashboard/bravo/leads");
  await expectNotFound(page, "/dashboard/alpha/events");
  await expectNotFound(page, "/dashboard/alpha/landing-pages");
  await expectNotFound(page, "/admin/sites");
  await expectNotFound(page, "/admin/outreach");
});

test("an assistant gets group meeting pages and the board, and nothing else", async ({ page }) => {
  await signIn(page, "amy@e2e.test");
  await expect(page).toHaveURL(/\/dashboard\/alpha\/meetings$/);
  expect(await sidebarLinks(page)).toEqual(["Group meeting pages", "Guests & leads"]);
  await expect(page.getByText("Signed in as")).toContainText("Assistant");

  for (const section of ["profile", "team", "front-page", "chair-page", "speakers", "trusted-advisors", "add-ons"]) {
    await expectNotFound(page, `/dashboard/alpha/${section}`);
  }
  await expectNotFound(page, "/admin/sites");
});

test("the test sign-in route cannot be used to post to the upload probe without being super admin", async ({ page }) => {
  await signIn(page, "alice@e2e.test");
  const response = await page.request.post("/api/edge-check", { data: "x".repeat(10) });
  expect(response.status()).toBe(403);
});

test("an address decides the site, and only the Worker's secret is believed", async ({ request }) => {
  const viaWorker = (host: string, secret = E2E_ENV.EDGE_SHARED_SECRET) =>
    request.get("/", { headers: { "x-site-host": host, "x-edge-secret": secret } });

  const alpha = await viaWorker("alpha.localhost");
  expect(alpha.status()).toBe(200);
  expect(await alpha.text()).toContain("Alpha CEO Group");

  const bravo = await viaWorker("bravo.localhost");
  expect(await bravo.text()).toContain("Bravo Leaders");

  // An address no site owns.
  expect((await viaWorker("nobody.example.org")).status()).toBe(404);

  // A wrong secret: the claimed address is ignored and the app host answers.
  const spoofed = await viaWorker("alpha.localhost", "a-guess");
  expect(await spoofed.text()).not.toContain("Alpha CEO Group");

  // The internal address behind the rewrite cannot be typed in.
  expect((await request.get("/sites/alpha.localhost")).status()).toBe(404);
});
