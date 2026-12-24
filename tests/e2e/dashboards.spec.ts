import { request as newRequest, expect, test, type Page } from "@playwright/test";
import { E2E_PORT } from "../../playwright.config";
import { acceptDialogs, addDnsRecord, answered, e2eDb, expectAccessible, expectNoSidewaysScroll, expectNotFound, expectToMatchDesign, fakeServices, open, phoneAt, resetDashboard, signIn, type DesignPart } from "./helpers";

/**
 * Dashboards, as the super admin keeps them: the list, a name, and the
 * addresses, with what a visitor gets on each. Runs in order; each test
 * builds on the one before.
 */
test.describe.configure({ mode: "serial" });

test.beforeAll(resetDashboard);
test.afterAll(resetDashboard);

const PAGE = "/admin/dashboards";
const row = (page: Page, hostname: string) => page.locator(`tr[data-address="${hostname}"]`);

/** What the app answers a visitor who comes in on an address. */
async function visit(host: string, path: string) {
  const context = await newRequest.newContext();
  const response = await context.get(`http://localhost:${E2E_PORT}${path}`, { headers: { host }, maxRedirects: 0 });
  const answer = { status: response.status(), location: response.headers()["location"] ?? null };
  await context.dispose();
  return answer;
}

test("the list and the open dashboard, as drawn", async ({ page, browser }) => {
  await signIn(page, "owner@e2e.test");
  await open(page, PAGE);
  await expect(page.getByRole("heading", { level: 1, name: "Dashboards" })).toBeVisible();
  await expect(page.locator(".t").first().locator("thead th")).toHaveText(["Dashboard", "Made for", "Addresses", "Landing page", "Open"]);
  const listed = page.locator('tr[data-dashboard="chair"]');
  await expect(listed).toContainText("Open below");
  await expect(listed).toContainText("Chairs of peer groups");
  await expect(listed).toContainText("Draft");
  await expect(page.getByLabel("Dashboard name")).toHaveValue("Chair Dashboard");
  await expect(row(page, "chair-dashboard.com")).toContainText("Not connected yet");
  await expect(row(page, "chair-dashboard.com").getByText("Main", { exact: true })).toBeVisible();
  await expect(row(page, "chairdashboard.com")).toContainText("Will send visitors on to chair-dashboard.com");
  // Exactly the words drawn.
  for (const words of ["Each dashboard is the same platform under a name that fits the people it is for.", "One address is the main one. Every other address sends visitors on to it for good, so search engines see one site, not copies."]) {
    await expect(page.getByText(words)).toBeVisible();
  }

  const box = ["width", "height"];
  const cell = ["paddingTop", "paddingLeft", "fontSize", "fontWeight", "color", "verticalAlign"];
  const list = "section.card:nth-of-type(1)";
  const addresses = "section.card:nth-of-type(2)";
  const parts: DesignPart[] = [
    { name: "page kicker", design: "main header > div > div", built: ".page-kicker", props: ["fontSize", "fontWeight", "color"] },
    { name: "page title", design: "main h1", built: ".page-title", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
    { name: "Add a dashboard", design: "main header .btn", built: ".page-head .btn", props: ["backgroundColor", "color", "minHeight", "fontSize", "fontWeight", "paddingLeft", "gap", ...box] },
    { name: "current link", design: '.nav a[aria-current="page"]', built: '.dash .nav a[aria-current="page"]', props: ["backgroundColor", "color", "minHeight"] },
    { name: "card", design: list, built: list, props: ["backgroundColor", "borderTopLeftRadius", "borderTopColor", "paddingTop", "paddingLeft", "marginTop", "boxShadow", "width"] },
    { name: "help", design: `${list} .help`, built: `${list} .help`, props: ["fontSize", "color", "lineHeight", "maxWidth", ...box] },
    { name: "list", design: `${list} .t`, built: `${list} .t`, props: ["minWidth", "width"] },
    { name: "list heading", design: `${list} thead th:nth-child(3)`, built: `${list} thead th:nth-child(3)`, props: ["backgroundColor", "letterSpacing", "textTransform", ...cell] },
    { name: "name in the list", design: `${list} tbody th .rt`, built: `${list} tbody th .row-title`, props: ["fontSize", "fontWeight", "color"] },
    { name: "Open below", design: `${list} tbody th .rs`, built: `${list} tbody th .row-note`, props: ["fontSize", "color", "lineHeight"] },
    { name: "made for", design: `${list} tbody td`, built: `${list} tbody td`, props: cell },
    { name: "Draft", design: `${list} tbody .pill`, built: `${list} tbody .pill`, props: ["backgroundColor", "color", "fontSize", "fontWeight", "paddingLeft"] },
    { name: "Open", design: `${list} tbody .btn`, built: `${list} tbody .btn`, props: ["backgroundColor", "color", "borderTopColor", "fontSize", ...box] },
    { name: "logo", design: 'img[src="./assets/dashboard-logo.png"]', built: ".db-open img", props: box },
    { name: "open name", design: 'main > div:nth-of-type(1) img + div > div:last-child', built: ".db-title", props: ["fontSize", "fontWeight", "color", "lineHeight", "marginTop"] },
    { name: "open kicker", design: 'main > div:nth-of-type(1) img + div > div:first-child', built: ".db-kicker", props: ["fontSize", "fontWeight", "color"] },
    { name: "second heading", design: `${addresses} .h2`, built: `${addresses} .h2`, props: ["fontSize", "fontWeight", "color", "lineHeight"] },
    { name: "label", design: `${addresses} .lbl`, built: `${addresses} .lbl`, props: ["fontSize", "fontWeight", "color", "marginBottom"] },
    { name: "box", design: `${addresses} .field`, built: `${addresses} .field`, props: ["borderTopColor", "borderTopLeftRadius", "fontSize", "color", ...box] },
    { name: "addresses", design: `${addresses} .t`, built: `${addresses} .t`, props: ["minWidth", "width"] },
    { name: "Main", design: `${addresses} .pill.ok`, built: `${addresses} .pill-ok`, props: ["backgroundColor", "color", "fontSize", "fontWeight"] },
    { name: "Make main", design: `${addresses} tbody tr:nth-child(2) td:nth-child(3) .btn`, built: `${addresses} tbody tr:nth-child(2) td:nth-child(3) .btn`, props: box },
    { name: "Show records", design: `${addresses} tbody td:nth-child(4) .btn`, built: `${addresses} tbody td:nth-child(4) .btn`, props: box },
  ];
  await expectToMatchDesign(page, browser, "SuperAdminDashboards.dc.html", parts);
  await expectAccessible(page);
});

test("a dashboard's name is saved, and another dashboard is held for later", async ({ page }) => {
  await signIn(page, "owner@e2e.test");
  await open(page, PAGE);
  await page.getByLabel("Dashboard name").fill("");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByText("Enter the dashboard's name.")).toBeVisible();
  await page.getByLabel("Dashboard name").fill("Chairs' Dashboard");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await expect(page.locator(".db-title")).toHaveText("Chairs' Dashboard");
  await page.getByLabel("Dashboard name").fill("Chair Dashboard");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.locator(".db-title")).toHaveText("Chair Dashboard");

  await page.getByRole("button", { name: "Add a dashboard" }).click();
  const sheet = page.getByRole("dialog", { name: "Add a dashboard" });
  await sheet.getByLabel("Dashboard name").fill("Chair Dashboard");
  await sheet.getByRole("button", { name: "Add dashboard" }).click();
  await expect(sheet.getByText("There is already a dashboard with that name.")).toBeVisible();
  await sheet.getByLabel("Dashboard name").fill("Speaker Dashboard");
  await sheet.getByLabel("Made for").fill("Professional speakers");
  await sheet.getByRole("button", { name: "Add dashboard" }).click();
  await page.waitForURL(`**${PAGE}/speaker`);
  await expect(page.locator('tr[data-dashboard="speaker"]')).toContainText("Later");
  await expect(page.locator(".db-title")).toHaveText("Speaker Dashboard");
  await expect(page.getByText("No address yet. The first one you add is the main one.")).toBeVisible();
  // The sidebar still says where we are.
  await expect(page.getByRole("navigation", { name: "Dashboard" }).getByRole("link", { name: "Dashboards" })).toHaveAttribute("aria-current", "page");
  await page.getByRole("link", { name: "Open Chair Dashboard" }).click();
  await expect(page.locator(".db-title")).toHaveText("Chair Dashboard");
  await expect(page.getByLabel("Dashboard name")).toHaveValue("Chair Dashboard");
});

test("an address is added, connected, made the main one and removed", async ({ page, request }) => {
  acceptDialogs(page);
  await signIn(page, "owner@e2e.test");
  await open(page, `${PAGE}/chair`);

  // An address a chair's site holds is refused, and so is one of the platform's own.
  await e2eDb().query("insert into site_domains (site_id, hostname) select id, 'held-by-a-chair.test' from sites where slug = 'hotel'");
  await page.getByRole("button", { name: "Add an address" }).click();
  for (const [typed, answer] of [
    ["held-by-a-chair.test", "That address is already in use, by a dashboard or a chair's site."],
    ["alpha.localhost", "That address already belongs to the platform. Enter another one."],
  ]) {
    await page.getByLabel("New address").fill(typed);
    await page.getByRole("button", { name: "Add address", exact: true }).click();
    await expect(page.getByText(answer)).toBeVisible();
  }
  await e2eDb().query("delete from site_domains where hostname = 'held-by-a-chair.test'");
  await page.getByLabel("New address").fill("https://www.chair-dashboard.com/");
  await page.getByRole("button", { name: "Add address", exact: true }).click();
  await expect(row(page, "www.chair-dashboard.com")).toContainText("Will send visitors on to chair-dashboard.com");

  // Its records, and then the address itself, connected.
  for (const hostname of ["chair-dashboard.com", "chairdashboard.com"]) {
    await page.getByRole("button", { name: `Show records for ${hostname}` }).click();
    const records = page.getByRole("group", { name: `Records for ${hostname}` });
    await expect(records.getByText("customers.localhost")).toBeVisible();
    await addDnsRecord(request, { type: "CNAME", name: hostname, content: "customers.localhost" });
    await records.getByRole("button", { name: "Check again" }).click();
    await expect(row(page, hostname).getByText("Connected", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: `Hide records for ${hostname}` }).click();
    await expect(records).toHaveCount(0);
  }

  // Off: no address answers, and none sends anybody on.
  expect(await visit("chairdashboard.com", "/")).toEqual({ status: 404, location: null });
  expect(await visit("chair-dashboard.com", "/")).toEqual({ status: 404, location: null });

  // On, the main address shows the landing page and the spare one leads to it.
  const shown = page.getByRole("switch", { name: "Show this dashboard to visitors" });
  await expect(shown).toBeDisabled();
  await page.getByRole("button", { name: "Publish changes" }).click();
  await expect(page.getByText("Published. Visitors see it once you switch the dashboard on, under Name and addresses.")).toBeVisible();
  await answered(page, () => shown.click());
  await expect(page.getByText("On. Visitors see the landing page at chair-dashboard.com.")).toBeVisible();
  expect(await visit("chairdashboard.com", "/request?from=email")).toEqual({ status: 301, location: "http://chair-dashboard.com/request?from=email" });
  expect(await visit("chair-dashboard.com", "/")).toEqual({ status: 200, location: null });
  expect(await visit("chair-dashboard.com", "/request")).toEqual({ status: 404, location: null });

  // An address that is not connected cannot take over from one that is.
  await page.getByRole("button", { name: "Make main: www.chair-dashboard.com" }).click();
  await expect(page.getByText("Connect this address first. Visitors use chair-dashboard.com until then.")).toBeVisible();
  await page.getByRole("button", { name: "Make main: chairdashboard.com" }).click();
  await expect(row(page, "chair-dashboard.com")).toContainText("Will send visitors on to chairdashboard.com");
  expect(await visit("chair-dashboard.com", "/")).toEqual({ status: 301, location: "http://chairdashboard.com/" });
  await page.getByRole("button", { name: "Make main: chair-dashboard.com" }).click();
  await expect(row(page, "chairdashboard.com")).toContainText("Will send visitors on to chair-dashboard.com");

  await page.getByRole("button", { name: "Show records for www.chair-dashboard.com" }).click();
  await page.getByRole("button", { name: "Remove this address" }).click();
  await expect(row(page, "www.chair-dashboard.com")).toHaveCount(0);
  await page.getByRole("button", { name: "Show records for chair-dashboard.com" }).click();
  await expect(page.getByRole("button", { name: "Check again" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove this address" })).toHaveCount(0);
  expect((await fakeServices(request)).calls.some((call) => call.includes("www.chair-dashboard.com"))).toBe(true);
  await answered(page, () => shown.click());
  expect(await visit("chair-dashboard.com", "/")).toEqual({ status: 404, location: null });
});

test("a chair finds no Dashboards screen and no link to one", async ({ page }) => {
  await signIn(page, "alice@e2e.test");
  await open(page, "/dashboard/alpha/front-page");
  await expect(page.getByRole("navigation", { name: "Dashboard" }).getByRole("link", { name: "Dashboards" })).toHaveCount(0);
  await expectNotFound(page, PAGE);
  await expectNotFound(page, `${PAGE}/chair`);
});

test.describe("on a phone", () => {
  test.use(phoneAt(390));
  test("the screen fits, and its tables scroll by themselves", async ({ page }) => {
    await signIn(page, "owner@e2e.test");
    await open(page, `${PAGE}/chair`);
    await expectNoSidewaysScroll(page);
    await page.getByRole("button", { name: "Show records for chair-dashboard.com" }).click();
    await expect(page.getByRole("group", { name: "Records for chair-dashboard.com" })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectAccessible(page);
  });
});
