import { expect, test } from "@playwright/test";
import { expectNotFound, signIn } from "./helpers";

/** The super admin's All chair sites screen, end to end. Runs in order. */
test.describe.configure({ mode: "serial" });

test("shows the feature table as drawn, with one column per chair site", async ({ page }) => {
  await signIn(page, "owner@e2e.test");
  await expect(page).toHaveURL(/\/admin\/sites$/);
  await expect(page.getByRole("heading", { level: 1, name: "All chair sites" })).toBeVisible();

  const table = page.getByRole("table").first();
  await expect(table.getByRole("columnheader")).toHaveText([
    "Feature",
    "New sites start with",
    "alpha.localhost",
    "bravo.localhost",
    "clarence-williams.localhost",
    "delta.localhost",
    "echo.localhost",
    "foxtrot.localhost",
    // recipients.spec.ts's own site.
    "redwood.localhost",
    "golf.localhost",
    "hotel.localhost",
    "india.localhost",
    "juliet.localhost",
    "kilo.localhost",
    "lima.localhost",
    "mike.localhost",
    "november.localhost",
    "oscar.localhost",
    "papa.localhost",
    // view-as.spec.ts's own site.
    "victor.localhost",
    // get-started.spec.ts's own sites, and the one its phone test uses.
    "kappa.localhost",
    "lambda.localhost",
    "sierra.localhost",
    "tango.localhost",
    "uniform.localhost",
    "omega.localhost",
    // slack.spec.ts's own site.
    "alpharetta.localhost",
    // landing-pages.spec.ts's own site with two co-chairs.
    "quebec.localhost",
    // every-page.spec.ts's own sites.
    "zulu.localhost",
    "yankee.localhost",
    "xray.localhost",
    "whiskey.localhost",
    "vega.localhost",
  ]);
  await expect(table.locator("tbody .row-title")).toHaveText([
    "Front page and templates",
    "Group meeting pages",
    "Guests & leads",
    "Chair page",
    "Speaker pages",
    "Co-chairs",
    "Events",
    "Event partners and sponsors",
    "Speaker pre-work",
    "AI landing pages",
    "Trusted Advisors page",
    "Get started",
    "More than one domain",
    "Different pages per domain",
    "Group and chair addresses",
    "Connect SendGrid",
    "Connect Cloudflare",
    "Connect Slack",
    "Connect Call Flow Tracker",
  ]);

  // Launch defaults: on for meetings, off for events, every integration off.
  await expect(page.getByRole("switch", { name: "Group meeting pages for alpha.localhost" })).toBeChecked();
  await expect(page.getByRole("switch", { name: "Events for alpha.localhost" })).not.toBeChecked();
  await expect(page.getByRole("switch", { name: "Connect SendGrid for alpha.localhost" })).not.toBeChecked();
  // The front page has no switch at all.
  await expect(page.getByRole("switch", { name: /Front page and templates/ })).toHaveCount(0);
});

test("switching a feature on makes it appear for that chair, and only that chair", async ({ page }) => {
  await signIn(page, "owner@e2e.test");
  const events = page.getByRole("switch", { name: "Events for alpha.localhost" });
  await events.click();
  await expect(events).toBeChecked();
  await page.reload();
  await expect(page.getByRole("switch", { name: "Events for alpha.localhost" })).toBeChecked();
  await expect(page.getByRole("switch", { name: "Events for bravo.localhost" })).not.toBeChecked();

  await signIn(page, "alice@e2e.test");
  await expect(page.getByRole("navigation", { name: "Dashboard" }).getByRole("link", { name: "Events" })).toBeVisible();
  const response = await page.goto("/dashboard/alpha/events");
  expect(response?.status()).toBe(200);

  await signIn(page, "bob@e2e.test");
  await expect(page.getByRole("navigation", { name: "Dashboard" }).getByRole("link", { name: "Events" })).toHaveCount(0);
  await expectNotFound(page, "/dashboard/bravo/events");
});

test("switching it off again removes it at once", async ({ page }) => {
  await signIn(page, "owner@e2e.test");
  const events = page.getByRole("switch", { name: "Events for alpha.localhost" });
  await events.click();
  await expect(events).not.toBeChecked();

  await signIn(page, "alice@e2e.test");
  await expectNotFound(page, "/dashboard/alpha/events");
});

test("the Trusted Advisors page stays locked until the group is verified", async ({ page }) => {
  await signIn(page, "owner@e2e.test");
  const groups = page.getByRole("region", { name: "Trusted Advisor groups" }).getByRole("table");
  const alpha = groups.getByRole("row", { name: /alpha\.localhost/ });
  const bravo = groups.getByRole("row", { name: /bravo\.localhost/ });

  // alpha has not asked: nothing to press, and the switch does not exist.
  await expect(alpha).toContainText("Has not asked");
  await expect(alpha).toContainText("Locked");
  await expect(alpha.getByRole("switch")).toHaveCount(0);

  // bravo has asked: not verified yet, switch present but locked.
  // The group by its Vistage number: the super admin checks it with Vistage.
  await expect(bravo).toContainText("TA 04417");
  await expect(bravo).toContainText("Not verified");
  await expect(bravo).toContainText("Asked on");
  const pageSwitch = page.getByRole("switch", { name: "Trusted Advisors page for bravo.localhost" });
  await expect(pageSwitch.first()).toBeDisabled();

  await bravo.getByLabel("How you verified TA 04417").fill("Confirmed with the regional office");
  await bravo.getByRole("button", { name: "Mark verified" }).click();
  await expect(bravo).toContainText("Verified");
  await expect(bravo).toContainText("Confirmed with Vistage on");

  // Now both places that show the switch are unlocked. Turn the page on.
  await expect(pageSwitch).toHaveCount(2);
  await pageSwitch.last().click();
  await expect(pageSwitch.last()).toBeChecked();
  await page.reload();
  await expect(pageSwitch.first()).toBeChecked();
  await expect(bravo.getByLabel("How you verified TA 04417")).toHaveValue("Confirmed with the regional office");

  // Removing verification turns the page off and locks it again.
  await bravo.getByRole("button", { name: "Remove" }).click();
  await expect(bravo).toContainText("Not verified");
  await expect(pageSwitch.last()).toBeDisabled();
  await expect(pageSwitch.last()).not.toBeChecked();
});

test("Add a chair site creates the site with the launch defaults and invites the chair", async ({ page }) => {
  await signIn(page, "owner@e2e.test");
  await page.getByRole("button", { name: "Add a chair site" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a chair site" });
  await expect(dialog).toBeVisible();

  // A reserved address is refused with a plain message.
  await dialog.getByLabel("Site name").fill("Admin Group");
  await dialog.getByLabel("Site address").fill("admin");
  await dialog.getByLabel("Chair's name").fill("Carol Chair");
  await dialog.getByLabel("Chair's email address").fill("carol@e2e.test");
  // A new site starts Free unless another level is chosen. This one has everything.
  await expect(dialog.getByLabel("Account level")).toHaveValue("free");
  await dialog.getByLabel("Account level").selectOption({ label: "Complimentary" });
  await dialog.getByRole("button", { name: "Create site and send invite" }).click();
  await expect(dialog.getByText("That name is reserved. Choose another.")).toBeVisible();

  // An address already in use is refused too.
  await dialog.getByLabel("Site address").fill("alpha");
  await dialog.getByRole("button", { name: "Create site and send invite" }).click();
  await expect(dialog.getByText("Another site already uses that address.")).toBeVisible();

  await dialog.getByLabel("Site name").fill("Charlie Peer Group");
  await dialog.getByLabel("Site address").fill("charlie");
  await dialog.getByRole("button", { name: "Create site and send invite" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Charlie Peer Group was created at charlie.localhost" })).toBeVisible();
  await expect(dialog).toBeHidden();

  await expect(page.getByRole("columnheader", { name: "charlie.localhost" })).toBeVisible();
  await expect(page.getByRole("switch", { name: "Group meeting pages for charlie.localhost" })).toBeChecked();
  await expect(page.getByRole("switch", { name: "Events for charlie.localhost" })).not.toBeChecked();
  await expect(page.getByRole("region", { name: "Trusted Advisor groups" }).getByRole("row", { name: /charlie\.localhost/ })).toContainText("Carol Chair (invited)");

  await expect(page.getByRole("switch", { name: "Get started for charlie.localhost" })).toBeChecked();

  // The invited chair signs in and lands in their own new site, on the guided set-up every new chair begins with.
  await signIn(page, "carol@e2e.test");
  await expect(page).toHaveURL(/\/dashboard\/charlie\/get-started$/);
  await expect(page.getByRole("heading", { level: 1, name: "Get started" })).toBeVisible();
});

test("a program PDF can be uploaded, replaced by a link, and is served", async ({ page }) => {
  await signIn(page, "owner@e2e.test");
  const pdfs = page.getByRole("region", { name: "Program PDFs" }).getByRole("table");
  const row = pdfs.getByRole("row", { name: /Chief Executive Program/ });
  await expect(row).toContainText("Missing");

  // Not a PDF: refused.
  await row.getByLabel("PDF for Chief Executive Program", { exact: true }).setInputFiles({
    name: "notes.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("this is not a pdf"),
  });
  await row.getByRole("button", { name: "Save" }).click();
  await expect(row.getByText("That file does not look like a PDF.")).toBeVisible();

  await row.getByLabel("PDF for Chief Executive Program", { exact: true }).setInputFiles({
    name: "One-Sheet-CE-2025.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(2048, 0x20)]),
  });
  await row.getByRole("button", { name: "Save" }).click();
  await expect(row).toContainText("Ready");
  const link = row.getByRole("link", { name: /One-Sheet-CE-2025\.pdf/ });
  const href = await link.getAttribute("href");
  const served = await page.request.get(href!);
  expect(served.status()).toBe(200);
  expect(served.headers()["content-type"]).toBe("application/pdf");

  // Replace it with a link to where the file already lives.
  await row.getByLabel("Or a link to the PDF for Chief Executive Program").fill("https://drive.google.com/file/d/example/view");
  await row.getByRole("button", { name: "Replace" }).click();
  await expect(row.getByRole("link", { name: /Linked file/ })).toBeVisible();
  const linked = await page.request.get((await row.getByRole("link", { name: /Linked file/ }).getAttribute("href"))!, {
    maxRedirects: 0,
  });
  expect(linked.status()).toBe(302);
  expect(linked.headers()["location"]).toBe("https://drive.google.com/file/d/example/view");
});
