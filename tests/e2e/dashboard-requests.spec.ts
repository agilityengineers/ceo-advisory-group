import { expect, test, type Page } from "@playwright/test";
import { answered, DASHBOARD_ADDRESS, e2eDb, expectAccessible, expectNoSidewaysScroll, expectNotFound, expectToMatchDesign, open, phoneAt, resetDashboard, showDashboard, signIn, type DesignPart } from "./helpers";

/** The Requests tab: who asked, the answer to them, and how a new one is announced. */
const TAB = "/admin/dashboards/chair/requests";
const HOOK = ["https://hooks.slack.com/services", "TREQUEST1", "BREQUEST1", "dashboardsecret9876"].join("/");

async function reset() {
  const db = e2eDb();
  await db.query("delete from dashboard_requests");
  await db.query("delete from dashboard_slack");
  await db.query("delete from platform_form_hits");
  await db.query("delete from outreach_chairs where email like '%@asked.test'");
  await db.query("update dashboards set request_email = true, request_slack = false, thank_you = ''");
}
test.beforeEach(reset);
test.afterAll(async () => {
  await reset();
  await resetDashboard();
});

/** As drawn: two new, one invited, one joined. */
async function drawnRequests() {
  const answers = (types: string[], more: string, co: string, area: string, other?: string) =>
    JSON.stringify([
      { question: "Your domain, if you have one", shortLabel: "Domain", kind: "short", purpose: "domain", answers: ["their-domain.com"] },
      { question: "Area you serve", shortLabel: "Area", kind: "short", purpose: "area", answers: [area] },
      { question: "What type of group do you have?", shortLabel: "Type of group", kind: "many", purpose: "group_types", answers: types, other },
      { question: "Do you have more than one group?", shortLabel: "More than one group", kind: "yesno", purpose: null, answers: [more] },
      { question: "Do you have a co-chair?", shortLabel: "Co-chair", kind: "yesno", purpose: null, answers: [co] },
    ]);
  const rows = [
    ["Name One", "one@asked.test", answers(["Chief executive", "Key group"], "Yes", "Yes", "City, State"), null, "5 minutes"],
    ["Name Two", "two@asked.test", answers(["Trusted advisor"], "No", "No", "City, State"), null, "10 minutes"],
    ["Name Three", "three@asked.test", answers(["Chief executive"], "No", "Yes", "City, State"), new Date(), "15 minutes"],
    // A chair of the test world: they have signed in.
    ["Name Four", "mia@e2e.test", answers(["Inside group", "Other"], "Yes", "No", "City, State", "their words"), null, "20 minutes"],
  ];
  for (const [name, email, given, invited, ago] of rows) {
    await e2eDb().query(
      `insert into dashboard_requests (dashboard_id, name, company, email, phone, arrived_on, answers, invited_at, created_at)
       select id, $1, 'Company', $2, '(404) 555-0100', 'chair-dashboard.localhost', $3, $4, now() - $5::interval from dashboards where key = 'chair'`,
      [name, email, given, invited, ago],
    );
  }
}

const world = async (page: Page) => (await page.request.get("/api/test-services")).json();
const row = (page: Page, name: string) => page.locator(`tr[data-request="${name}"]`);

test("the tab, as drawn", async ({ page, browser }) => {
  await drawnRequests();
  await signIn(page, "owner@e2e.test");
  await open(page, TAB);
  for (const words of [
    "A request moves on by itself once you invite the person, and again when they sign in. Invited and Joined are the same stages Chair outreach already uses.",
    "Send invitation adds the person to Chair outreach at Invited and emails them the usual join link, so they make their site the way every chair does. Nothing is sent until you press it. More holds Not now, and Remove.",
    "How you hear about it, and what the person reads after they press Request an invitation.",
    "The same alert Guests & leads can send, to the channel you connected.",
  ]) {
    await expect(page.getByText(words)).toBeVisible();
  }
  await expect(page.locator(".db-stages li")).toHaveText([/^1New2They asked/, /^2Invited1You sent/, /^3Joined1They signed in/, /^Not now0You chose/]);
  await expect(page.locator("tr[data-request]")).toHaveCount(2);
  await page.getByRole("button", { name: "All", exact: true }).click();
  await expect(page.locator("tr[data-request]")).toHaveCount(4);
  await expect(row(page, "Name Four").locator("td").nth(1)).toHaveText("Inside group, Other: their wordsMore than one group: YesCo-chair: NoCity, State");
  await expect(row(page, "Name Four").getByRole("link", { name: "Open their site" })).toHaveAttribute("href", /^\/dashboard\//);
  await page.getByRole("button", { name: "New", exact: true }).click();

  const size = ["width", "height"];
  const list = "section[aria-labelledby=db-requests]";
  const parts: DesignPart[] = [
    { name: "open tab", design: ".tab[aria-pressed=true]", built: ".db-tab[aria-current=page]", props: ["backgroundColor", "color", "fontSize", "fontWeight", ...size] },
    { name: "stages", design: "main section:nth-of-type(1)", built: "section[aria-labelledby=db-stages]", props: ["marginTop", "paddingTop", ...size] },
    { name: "a stage", design: "main section:nth-of-type(1) > div > div", built: ".db-stages li", props: ["borderTopLeftRadius", "paddingTop", "paddingLeft", ...size] },
    { name: "a stage's number", design: "main section:nth-of-type(1) > div > div span:first-child", built: ".db-stage-number", props: ["backgroundColor", "color", "fontSize", "fontWeight", ...size] },
    { name: "chosen filter", design: "main section:nth-of-type(2) button[aria-pressed=true]", built: ".db-filters [aria-pressed=true]", props: ["backgroundColor", "color", "fontSize", "fontWeight", ...size] },
    { name: "a filter", design: "main section:nth-of-type(2) button[aria-pressed=false]", built: ".db-filters [aria-pressed=false]", props: ["backgroundColor", "color", "fontSize", "fontWeight", ...size] },
    { name: "a heading", design: "main thead th", built: `${list} thead th`, props: ["backgroundColor", "color", "fontSize", "fontWeight", ...size] },
    { name: "a name", design: "main tbody .rt", built: `${list} tbody .row-title`, props: ["fontSize", "fontWeight", "color", "height"] },
    { name: "answers", design: "main tbody td:nth-of-type(2) .rs", built: `${list} tbody td:nth-of-type(2) .row-note`, props: ["fontSize", "lineHeight", "color", ...size] },
    { name: "New", design: "main tbody .pill", built: `${list} tbody .pill`, props: ["backgroundColor", "color", "fontSize", "fontWeight", ...size] },
    { name: "Send invitation", design: "main tbody .btn.gold", built: `${list} tbody .btn-primary`, props: ["backgroundColor", "color", "fontSize", "fontWeight", ...size] },
    { name: "a notice", design: "main section:nth-of-type(3) li", built: ".db-rows li", props: ["borderTopLeftRadius", ...size] },
    { name: "the thank-you message", design: "main textarea", built: "#db-thanks", props: ["fontSize", "lineHeight", ...size] },
  ];
  await expectToMatchDesign(page, browser, "SuperAdminRequests.dc.html", parts, "main h1");
  await expectAccessible(page);
});

test("from a request to an invitation: the notices, the answer, and the join link", async ({ page, request, browser }) => {
  await showDashboard(request);
  await signIn(page, "owner@e2e.test");
  await open(page, TAB);
  await expect(page.getByText("Nobody is waiting for an answer.")).toBeVisible();
  // The channel first, then the words they read.
  await page.getByRole("switch", { name: "Slack alert" }).click();
  await expect(page.getByText("Connect a Slack channel first, below.")).toBeVisible();
  await page.getByRole("button", { name: "Connect a channel" }).click();
  await page.getByLabel("Slack webhook address").fill(HOOK);
  await answered(page, () => page.getByRole("button", { name: "Test and save" }).click());
  await expect(page.getByText(/Webhook ending in 9876\./)).toBeVisible();
  await expect(page.getByRole("switch", { name: "Slack alert" })).toHaveAttribute("aria-checked", "true");
  await page.getByLabel("Thank-you message").fill("Thank you. Expect a call this week.");
  await answered(page, () => page.getByRole("button", { name: "Save message" }).click());

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(`${DASHBOARD_ADDRESS}/`);
  const form = visitor.locator("form.dl-form");
  for (const [label, value] of [["Your name", "Robin Roe"], ["Company name", "Roe Group"], ["Email", "robin@asked.test"], ["Phone", "404 555 0102"], ["Area you serve", "Macon, GA"]]) await form.getByLabel(label).fill(value);
  await form.getByRole("button", { name: "Request an invitation" }).click();
  await expect(visitor.getByText("Thank you. Expect a call this week.")).toBeVisible();
  const told = await world(page);
  expect(told.sent.find((one: { subject: string }) => one.subject === "Invitation request: Robin Roe").text).toContain("Phone: 404 555 0102");
  const post = JSON.stringify(told.slackPosts.at(-1));
  expect(post).toContain("Robin Roe");
  expect(post).not.toContain("555");

  await page.reload();
  await expect(row(page, "Robin Roe")).toContainText("No domain yet");
  await page.getByRole("button", { name: "More for Robin Roe" }).click();
  const sheet = page.getByRole("dialog", { name: "Robin Roe" });
  await expect(sheet.getByText("Macon, GA")).toBeVisible();
  await expectAccessible(page);
  await answered(page, () => sheet.getByRole("button", { name: "Not now" }).click());
  await expect(page.getByText("Robin Roe is under Not now. Nothing was sent to them.")).toBeVisible();
  await expect(row(page, "Robin Roe")).toHaveCount(0);
  await page.getByRole("button", { name: "Not now", exact: true }).click();
  await answered(page, () => page.getByRole("button", { name: "Send invitation to Robin Roe" }).click());
  await expect(page.getByText("The invitation was sent to Robin Roe.")).toBeVisible();
  await page.getByRole("button", { name: "Invited", exact: true }).click();
  await expect(row(page, "Robin Roe")).toContainText("Resend invite");

  const sent = (await world(page)).sent.find((one: { to: string }) => one.to === "robin@asked.test");
  expect(sent.subject).toBe("Your invitation to Chair Dashboard");
  await visitor.goto(/https?:\/\/\S+\/outreach\/join\/\S+/.exec(sent.text)![0]);
  await expect(visitor.getByRole("heading", { level: 2 })).toBeVisible();
  await expect(visitor.getByRole("heading", { name: "This link does not work" })).toHaveCount(0);
  await open(page, "/admin/outreach");
  await expect(page.locator('tr[data-chair="Robin Roe"]')).toContainText("Macon, GA");
});

test("a chair does not find the tab", async ({ page }) => {
  await signIn(page, "alice@e2e.test");
  await expectNotFound(page, TAB);
});

test.describe("on a phone", () => {
  test.use(phoneAt(390));
  test("the tab fits", async ({ page }) => {
    await drawnRequests();
    await signIn(page, "owner@e2e.test");
    await open(page, TAB);
    await expectNoSidewaysScroll(page);
    await expectAccessible(page);
  });
});
