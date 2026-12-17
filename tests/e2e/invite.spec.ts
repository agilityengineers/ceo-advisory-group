import { expect, test } from "@playwright/test";
import { e2eDb, expectAccessible, fakeServices, open, ready, signIn } from "./helpers";

/**
 * An invitation link, as a Vistage mailbox treats it: a mail filter opens
 * it before the person does. Opening it must use nothing up.
 */

// Alpha is shared with other tests, which expect Alice as its only chair: take the co-chair away again.
test.afterEach(async () => {
  const db = e2eDb();
  await db.query(`delete from site_members where user_id in (select id from users where email = 'cleo@e2e.test')`);
  await db.query(`delete from invitations where email = 'cleo@e2e.test'`);
  await db.query(`delete from users where email = 'cleo@e2e.test'`);
});

const linkIn = (text: string | undefined) => text?.split("\n").map((line) => line.trim()).find((line) => /\/invite\/[A-Za-z0-9_-]{43}$/.test(line));

test("a co-chair's invitation link can be opened twice, then accepted, and is used only then", async ({ page, browser, request }) => {
  await signIn(page, "alice@e2e.test");
  await open(page, "/dashboard/alpha/team");
  await page.getByLabel("Email address").fill("cleo@e2e.test");
  await page.getByLabel("Role", { exact: true }).selectOption({ label: "Co-chair" });
  await page.getByRole("button", { name: "Send invite" }).click();
  await expect(page.getByRole("status").filter({ hasText: "An invitation is on its way to cleo@e2e.test" })).toBeVisible();

  const mail = (await fakeServices(request)).sent.find((m) => m.to === "cleo@e2e.test");
  const link = linkIn(mail?.text);
  // Straight to the app's own address: no tracking redirect in between.
  expect(link).toBeDefined();
  expect(new URL(link!).host).toBe(new URL(page.url()).host);
  expect(mail?.text).not.toMatch(/sendgrid|clerk/i);

  // The chair who sent it is still signed in here: told so, not kept as the wrong person.
  await page.goto(link!);
  await expect(page.getByRole("heading", { name: "Sign out to accept this invitation" })).toBeVisible();
  await expect(page.getByText("You are signed in as alice@e2e.test.")).toBeVisible();
  await expectAccessible(page);

  // A mail filter opens it, then the person does: it still works.
  const cleo = await (await browser.newContext()).newPage();
  for (let i = 0; i < 2; i += 1) {
    await cleo.goto(link!);
    await expect(cleo.getByRole("heading", { name: "Set your password" })).toBeVisible();
  }
  const { rows } = await e2eDb().query(`select status from invitations where email = 'cleo@e2e.test'`);
  expect(rows).toEqual([{ status: "pending" }]);

  await ready(cleo);
  await cleo.getByRole("link", { name: "Continue" }).click();
  await cleo.getByRole("button", { name: "Sign in" }).click();
  await cleo.waitForURL(/\/dashboard\/alpha\//);

  // Used now, and the link says so.
  await cleo.goto(link!);
  await expect(cleo.getByRole("heading", { name: "This invitation has been used" })).toBeVisible();
});
