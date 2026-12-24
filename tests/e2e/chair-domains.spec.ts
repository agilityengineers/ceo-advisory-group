import { expect, test, type Page } from "@playwright/test";
import { E2E_PORT } from "../../playwright.config";
import { acceptDialogs, addDnsRecord, e2eDb, expectAccessible, expectNoSidewaysScroll, open, phoneAt, signIn } from "./helpers";

/**
 * A second and third domain on a chair's site, from the super admin's
 * switch to what a visitor gets. There is no drawing of the chair's
 * screen: it is built from the parts of the Domain card. The site is this
 * file's own. Runs in order; each test builds on the one before.
 */
test.describe.configure({ mode: "serial" });

const PROFILE = "/dashboard/maple/profile";
const card = (page: Page) => page.getByRole("region", { name: "More addresses", exact: true });
const row = (page: Page, name: string) => card(page).locator(`[data-address="${name}"]`);

test.beforeAll(async () => {
  const db = e2eDb();
  const one = async (sql: string, values: unknown[]) => (await db.query(sql, values)).rows[0].id as string;
  const site = await one("insert into sites (slug, name) values ('maple', 'Maple CEO Group') returning id", []);
  await db.query("insert into site_email_settings (site_id) values ($1)", [site]);
  for (const [email, first, role] of [["mara@e2e.test", "Mara", "chair"], ["milo@e2e.test", "Milo", "co_chair"]]) {
    const user = await one("insert into users (email, first_name, last_name) values ($1, $2, 'Lee') returning id", [email, first]);
    const member = await one("insert into site_members (site_id, user_id, role) values ($1, $2, $3) returning id", [site, user, role]);
    await db.query("insert into chair_profiles (site_id, member_id, first_name, last_name) values ($1, $2, $3, 'Lee')", [site, member, first]);
    await db.query("insert into chair_pages (site_id, member_id, mode, slug, story) values ($1, $2, 'own', $3, $4)", [site, member, `${first.toLowerCase()}-lee`, `${first} ran a company for twenty years.`]);
  }
});

/** All chair sites names each switch after the site's main address. */
async function switchForMaple(page: Page, name: string, address: string) {
  await signIn(page, "owner@e2e.test");
  await open(page, "/admin/sites");
  const toggle = page.getByRole("switch", { name: `${name} for ${address}` });
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(toggle).not.toHaveAttribute("data-busy", "true");
}

async function dns(page: Page, domain: string) {
  for (const name of [`www.${domain}`, domain]) await addDnsRecord(page.request, { type: "CNAME", name, content: "customers.localhost" });
}

/** What a visitor gets at an address of the site, without following where it leads. */
async function visit(page: Page, host: string, path = "/") {
  const response = await page.request.get(`http://localhost:${E2E_PORT}${path}`, { headers: { host }, maxRedirects: 0 });
  return { status: response.status(), location: response.headers().location ?? null, html: await response.text() };
}

test("nothing of it shows until the super admin switches it on; then it asks for a first domain", async ({ page }) => {
  await signIn(page, "mara@e2e.test");
  await open(page, PROFILE);
  await expect(card(page)).toHaveCount(0);

  await switchForMaple(page, "More than one domain", "maple.localhost");
  await signIn(page, "mara@e2e.test");
  await open(page, PROFILE);
  await expect(card(page)).toContainText("Connect your first domain above. Then you can add a second and a third here.");
  await expect(card(page).getByRole("table")).toHaveCount(0);
});

test("a chair adds a second domain, connects it, and makes it the main one", async ({ page }) => {
  await signIn(page, "mara@e2e.test");
  await dns(page, "maple-first.test");
  await open(page, PROFILE);
  await page.getByRole("radio", { name: /Use my own domain/ }).click();
  await page.getByLabel("Your domain", { exact: true }).fill("maple-first.test");
  await page.getByRole("button", { name: "Check my domain" }).click();
  await expect(row(page, "maple-first.test")).toContainText("Main address");
  await expect(row(page, "maple.localhost")).toContainText("The address we gave you");

  // Enter adds the domain, and saves nothing else on the page.
  const box = card(page).getByLabel("Another domain");
  await box.fill("not a domain");
  await box.press("Enter");
  await expect(card(page).getByRole("status")).toHaveText("That does not look like a domain. Enter it like yourdomain.com.");
  await expect(card(page).getByRole("button", { name: "Add domain" })).toBeEnabled();
  await box.fill("maple-second.test");
  await box.press("Enter");
  await expect(card(page).getByRole("status")).toHaveText("Added. Show its records and add them where the domain is managed.");
  await expect(row(page, "maple-second.test")).toContainText("Not connected");
  await expect(row(page, "maple-second.test").getByRole("button", { name: /Make main/ })).toHaveCount(0);

  await card(page).getByRole("button", { name: "Show records for maple-second.test" }).click();
  const records = card(page).getByRole("group", { name: "Records for maple-second.test" });
  await expect(records.getByRole("table").first().getByRole("row")).toHaveCount(3);
  await dns(page, "maple-second.test");
  await records.getByRole("button", { name: "Check again" }).click();
  await expect(card(page).getByRole("status")).toHaveText("Every record is live. Visitors can use maple-second.test.");
  await expect(row(page, "maple-second.test")).toContainText("Connected");
  await expectAccessible(page);

  await row(page, "maple-second.test").getByRole("button", { name: "Make main: maple-second.test" }).click();
  await expect(card(page).getByRole("status")).toHaveText("Your main address has changed. Your other domains keep working.");
  await expect(page.locator(".page-kicker")).toHaveText("maple-second.test");
  // With two domains, "Use the address we give you" waits until they are removed.
  await expect(page.getByRole("radio", { name: /Use the address we give you/ })).toBeDisabled();

  // Every address shows the site, and names the main one as its real address.
  for (const host of ["maple-first.test", "www.maple-second.test", "maple-second.test"]) {
    const { status, html } = await visit(page, host);
    expect(status, host).toBe(200);
    expect(html, host).toContain('<link rel="canonical" href="https://maple-second.test"/>');
  }
  expect((await visit(page, "maple-first.test", "/contact")).html).toContain('<link rel="canonical" href="https://maple-second.test/contact"/>');
});

test("a domain shows one chair's own page, and every other page has one address", async ({ page }) => {
  await switchForMaple(page, "Different pages per domain", "maple-second.test");
  await signIn(page, "mara@e2e.test");
  await open(page, PROFILE);
  // The main one has no choice to make.
  await expect(row(page, "maple-second.test")).toContainText("The whole site");
  const shows = card(page).getByRole("combobox", { name: "What maple-first.test shows" });
  await expect(shows.locator("option")).toHaveText(["The whole site", "Mara Lee's page", "Milo Lee's page"]);
  await shows.selectOption({ label: "Milo Lee's page" });
  await expect(card(page).getByRole("status")).toHaveText("Saved. Visitors see the change now.");
  await expect(row(page, "maple-first.test").getByRole("button", { name: /Make main/ })).toHaveCount(0);
  await expectAccessible(page);

  const own = await visit(page, "maple-first.test");
  expect(own.html).toContain("Milo ran a company for twenty years.");
  expect(own.html).toContain('<link rel="canonical" href="https://maple-first.test"/>');
  expect(own.html).toContain('href="/interview?from=chair"');
  expect((await visit(page, "maple-first.test", "/sitemap.xml")).html).toContain("<loc>https://maple-first.test/</loc>");
  expect((await visit(page, "maple-first.test", "/robots.txt")).html).toContain("Sitemap: https://maple-first.test/sitemap.xml");
  expect((await visit(page, "maple-first.test", "/interview")).status).toBe(200);
  // The rest of the site is at its main address, and this page is nowhere else.
  expect(await visit(page, "maple-first.test", "/contact?a=1")).toMatchObject({ status: 307, location: expect.stringContaining("//maple-second.test") });
  expect(await visit(page, "maple-second.test", "/chair/milo-lee")).toMatchObject({ status: 307, location: "https://maple-first.test/" });
  expect((await visit(page, "maple-second.test", "/chair/mara-lee")).status).toBe(200);
});

test("the board says which domain a person used", async ({ page }) => {
  await signIn(page, "mara@e2e.test");
  // The board's stages are made as it is first read.
  await open(page, "/dashboard/maple/leads");
  await e2eDb().query(
    `insert into leads (site_id, stage_id, kind, name, email, source, source_label, arrived_on)
     select s.id, (select id from lead_stages where site_id = s.id order by sort limit 1), 'lead', 'Pat Visitor', 'pat@visitor.test', 'front', 'CEO interview form', 'maple-first.test' from sites s where slug = 'maple'`,
  );
  await open(page, "/dashboard/maple/leads");
  await page.waitForLoadState("networkidle");
  await page.getByRole("link", { name: "Open Pat Visitor" }).click();
  await expect(page.getByRole("dialog").getByText("Address they used")).toBeVisible();
  await expect(page.getByRole("dialog").getByText("maple-first.test")).toBeVisible();
});

test("a chair removes a domain, and the site stays on the others", async ({ page }) => {
  acceptDialogs(page);
  await signIn(page, "mara@e2e.test");
  await open(page, PROFILE);
  await card(page).getByRole("button", { name: "Show records for maple-second.test" }).click();
  await card(page).getByRole("button", { name: "Remove this domain" }).click();
  await expect(row(page, "maple-second.test")).toHaveCount(0);
  // The one left shows Milo's page alone, so the starter address stands in until it shows the whole site again.
  await expect(row(page, "maple.localhost")).toContainText("Main address");
  await card(page).getByRole("combobox", { name: "What maple-first.test shows" }).selectOption({ label: "The whole site" });
  await expect(row(page, "maple-first.test")).toContainText("Main address");
});

test.describe("on a phone", () => {
  test.use(phoneAt(390));
  test("the card fits", async ({ page }) => {
    await signIn(page, "mara@e2e.test");
    await open(page, PROFILE);
    await expect(card(page)).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectAccessible(page);
  });
});
