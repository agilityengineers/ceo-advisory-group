import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { E2E_PORT } from "../../playwright.config";
import { addOutreachLinks, EVERY_PAGE, removeOutreachLinks, addBilling, removeBilling } from "./every-page-world";
import { DASHBOARD_ADDRESS, e2eDb, phoneAt, resetDashboard, showDashboard } from "./helpers";

/**
 * Every page, on a phone and on a wide screen.
 *
 * The rule: every public page and every dashboard page works on a phone and
 * meets WCAG AA. This walks the whole inventory of pages below, in their
 * main states, at 390 and at 1440 pixels wide, and on each one checks:
 *
 *   - an accessibility scan with the WCAG 2.0, 2.1 and 2.2 A and AA rules, and no violations;
 *   - no sideways page scroll on the phone;
 *   - every button, link and field at least 24 by 24 pixels (WCAG 2.2,
 *     "Target size"), apart from a link inside a sentence;
 *   - a visible focus indicator on everything the keyboard can reach;
 *   - one main heading, and a page title.
 *
 * The inventory fails when a page is added under src/app and left out.
 * It walks zulu, yankee, xray, whiskey, vega and main, which no other test touches
 * (every-page-world.ts); a page of another site would fetch and keep its
 * articles before that site's own tests set them up.
 */

const at = (slug: string, pathname = "/") => `http://${slug}.localhost:${E2E_PORT}${pathname}`;

type Person = "visitor" | "zed" | "yara" | "zack" | "cora" | "abe" | "xena" | "xia" | "xan" | "wes" | "vesna" | "owner";
const EMAILS: Record<Exclude<Person, "visitor">, string> = {
  zed: "zed@e2e.test",
  yara: "yara@e2e.test",
  zack: "zack@e2e.test",
  cora: "cora@e2e.test",
  abe: "abe@e2e.test",
  // Get started: xena's set-up is open three steps in, xia's is finished, xan has only just begun, and wes's site has it switched off.
  xena: "xena@e2e.test",
  xia: "xia@e2e.test",
  xan: "xan@e2e.test",
  wes: "wes@e2e.test",
  vesna: "vesna@e2e.test",
  owner: "owner@e2e.test",
};

/** The people who are not one of a site's team: what they are sent never names a group by its Vistage number. */
const OUTSIDERS: Person[] = ["visitor", "abe", "cora"];

type Visit = {
  /** The page as src/app names it: "app:/dashboard/[site]/leads" or "site:/meetings/[slug]", or "dashboard:/" for a dashboard's own address. */
  route: string;
  /** Which of the page's states this is. */
  state: string;
  as: Person;
  /** Where to go: a path on the app's own address, or a chair site's address. */
  url: string | (() => Promise<string>);
  status?: number;
  /** Puts the page into the state, once it has loaded. */
  then?: (page: Page) => Promise<void>;
  /** Scan findings the owner has chosen to keep, by rule, for the parts named. */
  keep?: Record<string, RegExp>;
};

/**
 * Template 1 reproduces the owner's current page colour for colour, as the
 * project rules require, and that page falls short of AA in two places:
 * the grey date and footer line, and a link told from its sentence by
 * colour alone. Only these are kept, so nothing else can join them.
 */
const CLASSIC_AS_DRAWN: Record<string, RegExp> = {
  "color-contrast": /cl-post-date|^footer$|^a\[href\$="(contact|terms|privacy)"\]$/,
  "link-in-text-block": /cl-vistage-more/,
};

/** One row's id, by its site and page name. */
async function idOf(table: string, site: string, slug: string): Promise<string> {
  const { rows } = await e2eDb().query(`select t.id from ${table} t join sites s on s.id = t.site_id where s.slug = $1 and t.slug = $2`, [site, slug]);
  if (!rows[0]) throw new Error(`no ${table} row ${site}/${slug}`);
  return rows[0].id as string;
}

/**
 * Sends a form with nothing in it, to show its messages. The browser's own
 * checks are set aside, so the server's messages are the ones shown, as a
 * browser without those checks would see them.
 */
const sendEmpty = (button: string | RegExp) => async (page: Page) => {
  await page.waitForLoadState("networkidle");
  await page.locator("form").evaluateAll((forms) => forms.forEach((form) => ((form as HTMLFormElement).noValidate = true)));
  await page.getByRole("button", { name: button }).click();
  await expect(page.getByRole("alert").first()).toBeVisible();
};

/** Get started, for the chair whose set-up is open on xray. */
const GET_STARTED = "/dashboard/xray/get-started";

/** The step of Get started that is on screen, by its heading. */
const onStep = (title: string) => async (page: Page) => {
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { level: 1, name: "Get started" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: title, exact: true })).toBeVisible();
};

const VISITS: Visit[] = [
  /* -------------------------------------------------------------- the app's own address */
  { route: "app:/", state: "signed out", as: "visitor", url: "/" },
  { route: "app:/sign-in/[[...rest]]", state: "signed out", as: "visitor", url: "/sign-in" },
  { route: "app:/accept-invitation", state: "no invitation: sent on to sign in", as: "visitor", url: "/accept-invitation" },
  { route: "app:/invite/[token]", state: "a waiting invitation: set your password", as: "visitor", url: `/invite/${EVERY_PAGE.inviteOpen}` },
  { route: "app:/invite/[token]", state: "signed in as someone else: sign out first", as: "owner", url: `/invite/${EVERY_PAGE.inviteOpen}` },
  { route: "app:/invite/[token]", state: "expired: send me a new link", as: "visitor", url: `/invite/${EVERY_PAGE.inviteExpired}` },
  { route: "app:/invite/[token]", state: "already used: sign in", as: "visitor", url: `/invite/${EVERY_PAGE.inviteUsed}` },
  { route: "app:/invite/[token]", state: "a link that does not work", as: "visitor", url: "/invite/no-such-invitation-link-000000000000" },
  { route: "app:/admin", state: "signed out: sent on to sign in", as: "visitor", url: "/admin" },
  { route: "app:/privacy", state: "the platform's own", as: "visitor", url: "/privacy" },
  { route: "app:/terms", state: "the platform's own", as: "visitor", url: "/terms" },
  { route: "app:/[...missing]", state: "an address that does not exist", as: "visitor", url: "/no-such-page", status: 404 },
  { route: "app:/[...missing]", state: "signed in, an address that does not exist", as: "zed", url: "/dashboard/zulu/no-such-screen", status: 404 },
  { route: "app:/admin/sites", state: "the super admin, every site", as: "owner", url: "/admin/sites" },
  { route: "app:/admin/outreach", state: "the super admin, with a chair on the list", as: "owner", url: "/admin/outreach" },
  { route: "app:/admin/dashboards", state: "the super admin, with the records of an address and the form to add another", as: "owner", url: "/admin/dashboards", then: async (page) => {
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Show records for chairdashboard.com" }).click();
    await expect(page.getByRole("region", { name: "Records for chairdashboard.com" })).toBeVisible();
    await page.getByRole("button", { name: "Add an address" }).click();
    await expect(page.getByLabel("New address")).toBeVisible();
  } },
  { route: "app:/admin/dashboards", state: "the super admin, adding a dashboard", as: "owner", url: "/admin/dashboards", then: async (page) => {
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Add a dashboard" }).click();
    await expect(page.getByRole("dialog", { name: "Add a dashboard" })).toBeVisible();
  } },
  { route: "app:/admin/dashboards", state: "a chair: not found", as: "zed", url: "/admin/dashboards", status: 404 },
  { route: "app:/admin/dashboards/[key]", state: "the super admin, one of them open", as: "owner", url: "/admin/dashboards/chair" },
  { route: "app:/admin/dashboards/[key]/invitation-form", state: "the super admin, with a question open and a group type being added", as: "owner", url: "/admin/dashboards/chair/invitation-form", then: async (page) => {
    await page.getByRole("button", { name: "Edit Do you have a co-chair?" }).click();
    await expect(page.getByRole("textbox", { name: "Question", exact: true })).toHaveValue("Do you have a co-chair?");
    await page.getByRole("button", { name: "Copy questions from another dashboard" }).click();
    await page.getByRole("button", { name: "Add a group type" }).click();
    await page.getByRole("button", { name: "Save group type" }).click();
    await expect(page.getByText("Write the name visitors see.")).toBeVisible();
  } },
  { route: "app:/admin/dashboards/[key]/invitation-form", state: "a chair: not found", as: "zed", url: "/admin/dashboards/chair/invitation-form", status: 404 },
  { route: "app:/admin/dashboards/[key]/requests", state: "the super admin, with somebody waiting, their request open", as: "owner", url: "/admin/dashboards/chair/requests", then: async (page) => {
    await e2eDb().query(`insert into dashboard_requests (dashboard_id, name, company, email, phone, arrived_on, answers) select id, 'Walk Person', 'Walk and Company', 'walk@walk.test', '(404) 555-0100', 'chair-dashboard.localhost', '[{"question":"Area you serve","shortLabel":"Area","kind":"short","purpose":"area","answers":["Macon, GA"]}]' from dashboards where key = 'chair'`);
    await page.reload();
    await page.getByRole("button", { name: "Connect a channel" }).click();
    await page.getByRole("button", { name: "Test and save" }).click();
    await expect(page.getByText("That is not a Slack webhook address.")).toBeVisible();
    await page.getByRole("button", { name: "More for Walk Person" }).first().click();
    await expect(page.getByRole("dialog", { name: "Walk Person" })).toBeVisible();
  } },
  { route: "app:/admin/dashboards/[key]/requests", state: "a chair: not found", as: "zed", url: "/admin/dashboards/chair/requests", status: 404 },
  { route: "app:/preview/dashboard/[key]", state: "a dashboard's landing page, for the super admin", as: "owner", url: "/preview/dashboard/chair" },
  { route: "app:/preview/dashboard/[key]", state: "a chair: not found", as: "zed", url: "/preview/dashboard/chair", status: 404 },
  { route: "app:/admin/dashboards/[key]", state: "one that does not exist", as: "owner", url: "/admin/dashboards/no-such-dashboard", status: 404 },
  { route: "app:/admin/dashboards/[key]", state: "a chair: not found", as: "zed", url: "/admin/dashboards/chair", status: 404 },
  { route: "app:/admin/sites", state: "a chair: not found", as: "zed", url: "/admin/sites", status: 404 },
  { route: "app:/admin/people", state: "the super admin, everyone who has signed in", as: "owner", url: "/admin/people" },
  { route: "app:/admin/people", state: "nobody matches what was typed", as: "owner", url: "/admin/people", then: async (page) => {
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Find a person").fill("nobody at all");
    await expect(page.getByText("Nobody matches that.")).toBeVisible();
  } },
  { route: "app:/admin/people", state: "a chair: not found", as: "zed", url: "/admin/people", status: 404 },
  { route: "app:/admin/email", state: "the super admin, every message the platform sent", as: "owner", url: "/admin/email" },
  { route: "app:/admin/email", state: "no message matches what was typed", as: "owner", url: "/admin/email", then: async (page) => {
    await page.waitForLoadState("networkidle");
    const find = page.getByLabel("Find a message");
    // Before anything has been sent there is no list to search.
    if (await find.count()) {
      await find.fill("nobody at all");
      await expect(page.getByText("No message matches that.")).toBeVisible();
    }
  } },
  { route: "app:/admin/email", state: "a chair: not found", as: "zed", url: "/admin/email", status: 404 },
  { route: "app:/admin/areas", state: "area pages, one published and one not", as: "owner", url: "/admin/areas" },
  { route: "app:/admin/areas", state: "a chair: not found", as: "zed", url: "/admin/areas", status: 404 },
  { route: "app:/admin/billing", state: "plans, add-on prices, and one chair's account open", as: "owner", url: "/admin/billing", then: async (page) => {
    const zulu = page.locator("details.bl-site", { hasText: "Authority Track" });
    await zulu.locator("summary").click();
    await expect(zulu.locator(".bl-subs li")).toHaveCount(1);
  } },
  { route: "app:/admin/billing", state: "a chair: not found", as: "zed", url: "/admin/billing", status: 404 },
  { route: "app:/dashboard/[site]/meetings", state: "the super admin viewing as an assistant, with the bar across the top", as: "owner", url: "/admin/people", then: async (page) => {
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Find a person").fill("zack@e2e.test");
    await page.getByRole("button", { name: "View as Zack Assistant" }).click();
    await page.waitForURL(/\/dashboard\/zulu\/meetings$/);
    await expect(page.getByRole("complementary", { name: "View as" })).toBeVisible();
  } },
  { route: "app:/admin/main-site", state: "the super admin is sent on to the main site's board", as: "owner", url: "/admin/main-site" },
  { route: "app:/admin/main-site", state: "a chair: not found", as: "zed", url: "/admin/main-site", status: 404 },
  { route: "app:/advisor/sign-in/[[...rest]]", state: "signed out", as: "visitor", url: "/advisor/sign-in" },
  { route: "app:/advisor/sign-in/[[...rest]]", state: "from a site's page: its group and the group's chairs", as: "visitor", url: "/advisor/sign-in?site=zulu" },
  { route: "app:/advisor/accept-invitation/[site]", state: "no invitation: sent on to sign in", as: "visitor", url: "/advisor/accept-invitation/zulu" },
  { route: "app:/advisor", state: "an advisor in one group lands on their profile", as: "abe", url: "/advisor" },
  { route: "app:/advisor/[site]", state: "the advisor's own profile", as: "abe", url: "/advisor/zulu" },
  { route: "app:/advisor/[site]/preview", state: "the advisor's preview", as: "abe", url: "/advisor/zulu/preview" },
  { route: "app:/co-host", state: "a co-host with one event", as: "cora", url: "/co-host" },
  { route: "app:/co-host/[site]/[id]", state: "the event, as its co-host", as: "cora", url: async () => `/co-host/zulu/${await idOf("events", "zulu", "zulu-summit")}` },
  { route: "app:/co-host/[site]/[id]/sign-ups", state: "the sign-ups, as its co-host", as: "cora", url: async () => `/co-host/zulu/${await idOf("events", "zulu", "zulu-summit")}/sign-ups` },
  { route: "app:/dashboard", state: "a chair is sent on to their front page", as: "zed", url: "/dashboard" },
  { route: "app:/dashboard/[site]/get-started", state: "About you, filled in", as: "xena", url: `${GET_STARTED}?step=about`, then: onStep("About you") },
  { route: "app:/dashboard/[site]/get-started", state: "About you, with mistakes", as: "xena", url: `${GET_STARTED}?step=about`, then: async (page) => {
    await page.waitForLoadState("networkidle");
    await page.getByLabel("First name").fill("");
    await page.getByLabel("Last name").fill("");
    await page.getByRole("button", { name: "Save and continue" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Nothing was saved yet. Check the fields marked below." })).toBeVisible();
    await expect(page.getByText("Enter your first name.")).toBeVisible();
    await expect(page.getByText("Enter your last name.")).toBeVisible();
  } },
  { route: "app:/dashboard/[site]/get-started", state: "Your groups: three groups, one of a type the chair named", as: "xena", url: `${GET_STARTED}?step=groups`, then: onStep("Your groups") },
  { route: "app:/dashboard/[site]/get-started", state: "Your groups, with mistakes", as: "xena", url: `${GET_STARTED}?step=groups`, then: async (page) => {
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Type name").fill("");
    await page.getByRole("button", { name: "Save and continue" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Nothing was saved yet." })).toBeVisible();
    await expect(page.getByText("Choose a type for Xray Peer Circle.")).toBeVisible();
  } },
  { route: "app:/dashboard/[site]/get-started", state: "When and where you meet: a page drafted here, one drafted elsewhere, and a group with no date yet", as: "xena", url: `${GET_STARTED}?step=logistics`, then: async (page) => {
    await onStep("When and where you meet")(page);
    await expect(page.getByText("A meeting page is drafted for this date.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Open that meeting page, for Xray Key Executives" })).toBeVisible();
    await expect(page.getByLabel("Next meeting date for Xray Peer Circle")).toHaveValue("");
  } },
  { route: "app:/dashboard/[site]/get-started", state: "Your website: where a chair three steps in is sent after signing in", as: "xena", url: "/dashboard", then: onStep("Your website") },
  { route: "app:/dashboard/[site]/get-started", state: "Review and publish, with a front page change and a meeting page to publish", as: "xena", url: `${GET_STARTED}?step=review`, then: async (page) => {
    await onStep("Review and publish")(page);
    // Only the footer differs from what visitors see: the design stays Midnight.
    await expect(page.getByText("Every page at xray.localhost gets the footer you gave.")).toBeVisible();
    await expect(page.getByText(/^Your Small Business meeting page for .+ goes live, with the form guests use to ask for a seat\.$/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Publish and finish" })).toBeVisible();
  } },
  { route: "app:/dashboard/[site]/get-started", state: "Your groups, with nothing added: asked for at least one", as: "xan", url: `${GET_STARTED}?step=groups`, then: async (page) => {
    await onStep("Your groups")(page);
    await page.getByRole("button", { name: "Save and continue" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Add at least one group, or choose Skip this step." })).toBeVisible();
  } },
  { route: "app:/dashboard/[site]/get-started", state: "When and where you meet, for a chair with no group yet: one meeting and its type", as: "xan", url: `${GET_STARTED}?step=logistics`, then: async (page) => {
    await onStep("When and where you meet")(page);
    await expect(page.getByLabel("Meeting type")).toBeVisible();
    await expect(page.getByLabel("Next meeting date", { exact: true })).toBeVisible();
  } },
  { route: "app:/dashboard/[site]/get-started", state: "Review and publish, refused: the chair's name is still needed", as: "xan", url: `${GET_STARTED}?step=review`, then: async (page) => {
    await onStep("Review and publish")(page);
    await expect(page.getByText("Still needed: your first name and your last name.")).toBeVisible();
    await page.getByRole("button", { name: "Finish without publishing" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Not finished yet. Open About you, check your first name and your last name, and save that step." })).toBeVisible();
  } },
  { route: "app:/dashboard/[site]/get-started", state: "finished: You are set up", as: "xia", url: GET_STARTED, then: async (page) => {
    await expect(page.getByRole("heading", { level: 2, name: "You are set up" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Your chair page" })).toBeVisible();
  } },
  { route: "app:/dashboard/[site]/get-started", state: "an assistant: not found", as: "zack", url: "/dashboard/zulu/get-started", status: 404 },
  { route: "app:/dashboard/[site]/get-started", state: "switched off: not found", as: "wes", url: "/dashboard/whiskey/get-started", status: 404 },
  { route: "app:/dashboard/[site]/profile", state: "filled, with Slack connected and its last post failed", as: "zed", url: "/dashboard/zulu/profile" },
  { route: "app:/dashboard/[site]/profile", state: "more addresses: domains and names, with one domain's records open", as: "zed", url: "/dashboard/zulu/profile", then: async (page) => {
    await page.getByRole("button", { name: "Show records for zulu-group.test" }).click();
    await expect(page.getByRole("group", { name: "Records for zulu-group.test" })).toBeVisible();
  } },
  { route: "app:/dashboard/[site]/profile", state: "with mistakes", as: "zed", url: "/dashboard/zulu/profile", then: async (page) => {
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Booking link").fill("not a link");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Enter the full link, such as https://example.com/you.")).toBeVisible();
  } },
  { route: "app:/dashboard/[site]/profile", state: "Slack switched on, not connected, pasting a webhook address", as: "wes", url: "/dashboard/whiskey/profile", then: async (page) => {
    await page.waitForLoadState("networkidle");
    await page.locator('[data-integration="slack"]').getByRole("button", { name: "Paste a webhook address" }).click();
    await expect(page.getByLabel("Slack webhook address")).toBeVisible();
  } },
  { route: "app:/dashboard/[site]/team", state: "a chair, a co-chair and an assistant", as: "zed", url: "/dashboard/zulu/team" },
  { route: "app:/dashboard/[site]/front-page", state: "a Modern page with co-chairs, six member videos and videos kept for landing pages", as: "zed", url: "/dashboard/zulu/front-page" },
  ...[
    ["Text and image", "Why CEOs join a peer advisory group"],
    ["Call to action", "Ready to explore a private CEO peer group?"],
    ["Highlights", "What members gain"],
    ["Questions and answers", "Frequently asked questions"],
  ].map(
    ([kind, heading]): Visit => ({
      route: "app:/dashboard/[site]/front-page",
      state: `a custom section open for editing: ${kind}`,
      as: "zed",
      url: "/dashboard/zulu/front-page",
      then: async (page) => {
        await page.waitForLoadState("networkidle");
        await page.getByRole("button", { name: `Edit ${heading}` }).click();
        const editor = page.locator("[data-custom-editor]");
        await expect(editor.getByText(`${kind} section`, { exact: true })).toBeVisible();
        await expect(editor.getByLabel("Heading", { exact: true })).toHaveValue(heading);
      },
    }),
  ),
  { route: "app:/dashboard/[site]/chair-page", state: "a page on the chair's own site", as: "zed", url: "/dashboard/zulu/chair-page" },
  { route: "app:/dashboard/[site]/meetings", state: "three pages, and the question about co-chair Zia, who joined after the one coming up was published", as: "zed", url: "/dashboard/zulu/meetings" },
  { route: "app:/dashboard/[site]/meetings", state: "empty", as: "yara", url: "/dashboard/yankee/meetings" },
  { route: "app:/dashboard/[site]/meetings/new", state: "a new page", as: "zed", url: "/dashboard/zulu/meetings/new" },
  { route: "app:/dashboard/[site]/meetings/[id]", state: "a published page", as: "zed", url: async () => `/dashboard/zulu/meetings/${await idOf("meeting_pages", "zulu", "zulu-coming")}` },
  { route: "app:/dashboard/[site]/meetings/[id]", state: "a Trusted Advisor page: a firm, a profession and the industries served", as: "zed", url: async () => `/dashboard/zulu/meetings/${await idOf("meeting_pages", "zulu", "zulu-advisors")}` },
  { route: "app:/dashboard/[site]/leads", state: "empty", as: "yara", url: "/dashboard/yankee/leads" },
  { route: "app:/dashboard/[site]/leads", state: "with people on it, and Also post to Slack", as: "zed", url: "/dashboard/zulu/leads" },
  { route: "app:/dashboard/[site]/leads", state: "people from the general site, on their own tab", as: "zed", url: "/dashboard/zulu/leads", then: async (page) => {
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: /^General site/ }).click();
    await expect(page.getByRole("link", { name: "Open Gail General" })).toBeVisible();
  } },
  { route: "app:/dashboard/[site]/leads", state: "copies of requests to other chairs, on their own tab", as: "zed", url: "/dashboard/zulu/leads", then: async (page) => {
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: /^Other chairs' pages/ }).click();
    await expect(page.getByRole("region", { name: "Requests to other chairs" }).getByRole("row", { name: /Otis Other/ })).toBeVisible();
  } },
  { route: "app:/dashboard/[site]/leads", state: "Also post to Slack, with Slack not connected yet", as: "wes", url: "/dashboard/whiskey/leads" },
  { route: "app:/dashboard/[site]/leads", state: "a Trusted Advisor guest open: profession and industries served", as: "zed", url: "/dashboard/zulu/leads", then: async (page) => {
    await page.waitForLoadState("networkidle");
    await page.getByRole("link", { name: "Open Tara Advisor" }).click();
    await expect(page.getByRole("dialog").getByRole("heading", { name: "Tara Advisor" })).toBeVisible();
  } },
  { route: "app:/dashboard/[site]/leads", state: "the main site's board: the people who asked there, each with their city and state", as: "owner", url: "/dashboard/main/leads" },
  { route: "app:/dashboard/[site]/leads", state: "the main site's board, with a person open", as: "owner", url: "/dashboard/main/leads", then: async (page) => {
    await page.waitForLoadState("networkidle");
    await page.getByRole("link", { name: "Open Wanda Waiting" }).click();
    await expect(page.getByRole("dialog").getByRole("heading", { name: "Wanda Waiting" })).toBeVisible();
  } },
  { route: "app:/dashboard/[site]/front-page", state: "the main site's front page settings", as: "owner", url: "/dashboard/main/front-page" },
  { route: "app:/dashboard/[site]/speakers", state: "one speaker", as: "zed", url: "/dashboard/zulu/speakers" },
  { route: "app:/dashboard/[site]/speakers", state: "empty", as: "yara", url: "/dashboard/yankee/speakers" },
  { route: "app:/dashboard/[site]/speakers/[id]", state: "a published speaker", as: "zed", url: async () => `/dashboard/zulu/speakers/${await idOf("speakers", "zulu", "sky-speaker")}` },
  { route: "app:/dashboard/[site]/events", state: "one event, and the question about co-chair Zia, who joined after it was published", as: "zed", url: "/dashboard/zulu/events" },
  { route: "app:/dashboard/[site]/events", state: "switched off: not found", as: "yara", url: "/dashboard/yankee/events", status: 404 },
  { route: "app:/dashboard/[site]/events/new", state: "a new event", as: "zed", url: "/dashboard/zulu/events/new" },
  { route: "app:/dashboard/[site]/events/[id]", state: "a published event", as: "zed", url: async () => `/dashboard/zulu/events/${await idOf("events", "zulu", "zulu-summit")}` },
  { route: "app:/dashboard/[site]/events/[id]/sign-ups", state: "a seat and a request", as: "zed", url: async () => `/dashboard/zulu/events/${await idOf("events", "zulu", "zulu-summit")}/sign-ups` },
  { route: "app:/dashboard/[site]/trusted-advisors", state: "verified, with an advisor", as: "zed", url: "/dashboard/zulu/trusted-advisors" },
  { route: "app:/dashboard/[site]/trusted-advisors", state: "locked: Ask to be verified", as: "yara", url: "/dashboard/yankee/trusted-advisors" },
  { route: "app:/dashboard/[site]/landing-pages", state: "the list of three pages, with nothing found", as: "zed", url: "/dashboard/zulu/landing-pages", then: async (page) => {
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Find a page").fill("plumbing");
    await expect(page.getByRole("button", { name: "Show every page" })).toBeVisible();
  } },
  { route: "app:/dashboard/[site]/trusted-advisors/[id]", state: "an advisor open for editing", as: "zed", url: async () => `/dashboard/zulu/trusted-advisors/${await idOf("advisors", "zulu", "abe-abbott")}` },
  { route: "app:/dashboard/[site]/landing-pages", state: "no AI key: the form is greyed out", as: "zed", url: "/dashboard/zulu/landing-pages" },
  { route: "app:/dashboard/[site]/landing-pages/[id]", state: "a published page, with its own videos ticked", as: "zed", url: async () => `/dashboard/zulu/landing-pages/${await idOf("landing_pages", "zulu", "manufacturing-north-atlanta")}` },
  { route: "app:/dashboard/[site]/add-ons", state: "the add-ons on offer, the plan the site pays for and what it includes", as: "zed", url: "/dashboard/zulu/add-ons", then: async (page) => {
    await expect(page.getByRole("region", { name: "Your account" })).toContainText("Authority Track, $1,497 a month");
    await expect(page.locator('[data-add-on="Insta Newsletter"]')).toContainText("Included in your plan");
  } },
  { route: "app:/dashboard/[site]/add-ons", state: "a free account, with the plans on offer and Ask about upgrading", as: "vesna", url: "/dashboard/vega/add-ons", then: async (page) => {
    await expect(page.getByRole("region", { name: "Your account" }).locator("[data-plan]")).toHaveCount(2);
    await expect(page.locator('[data-add-on="Premium Leads"]')).toContainText("$197 a month");
  } },
  { route: "app:/dashboard/[site]/profile", state: "a free account: no domain of its own", as: "vesna", url: "/dashboard/vega/profile" },
  { route: "app:/dashboard/[site]/front-page", state: "a free account has no front page: not found", as: "vesna", url: "/dashboard/vega/front-page", status: 404 },
  { route: "app:/dashboard/[site]/meetings", state: "an assistant", as: "zack", url: "/dashboard/zulu/meetings" },
  { route: "app:/outreach/join/[token]", state: "a link that works", as: "visitor", url: `/outreach/join/${EVERY_PAGE.joinToken}` },
  { route: "app:/outreach/join/[token]", state: "with mistakes", as: "visitor", url: `/outreach/join/${EVERY_PAGE.joinToken}`, then: sendEmpty("Create my site") },
  { route: "app:/outreach/join/[token]", state: "a link that no longer works", as: "visitor", url: "/outreach/join/not-a-real-token-at-all-000000" },
  { route: "app:/outreach/feedback/[token]", state: "a link that works", as: "visitor", url: `/outreach/feedback/${EVERY_PAGE.feedbackToken}` },
  { route: "app:/outreach/unsubscribe/[token]", state: "a link that works", as: "visitor", url: `/outreach/unsubscribe/${EVERY_PAGE.unsubscribeToken}` },
  { route: "app:/preview/[site]/[[...page]]", state: "the front page's draft", as: "zed", url: "/preview/zulu" },
  { route: "app:/preview/[site]/[[...page]]", state: "the interview page's draft", as: "zed", url: "/preview/zulu/interview" },
  { route: "app:/preview/[site]/[[...page]]", state: "a legal page's draft", as: "zed", url: "/preview/zulu/terms" },
  { route: "app:/preview/[site]/[[...page]]", state: "the main site's draft, with no chair on it", as: "owner", url: "/preview/main", keep: CLASSIC_AS_DRAWN },
  { route: "app:/preview/[site]/[[...page]]", state: "the main site's interview form, asking for city and state", as: "owner", url: "/preview/main/interview" },
  { route: "app:/preview/[site]/meetings/[id]", state: "a page never published", as: "zed", url: async () => `/preview/zulu/meetings/${await idOf("meeting_pages", "zulu", "zulu-draft")}` },
  { route: "app:/preview/[site]/speakers/[id]", state: "a speaker", as: "zed", url: async () => `/preview/zulu/speakers/${await idOf("speakers", "zulu", "sky-speaker")}` },
  { route: "app:/preview/[site]/events/[id]", state: "an event", as: "zed", url: async () => `/preview/zulu/events/${await idOf("events", "zulu", "zulu-summit")}` },
  { route: "app:/preview/[site]/trusted-advisors", state: "the page", as: "zed", url: "/preview/zulu/trusted-advisors" },
  { route: "app:/preview/[site]/trusted-advisors/[id]", state: "an advisor", as: "zed", url: async () => `/preview/zulu/trusted-advisors/${await idOf("advisors", "zulu", "abe-abbott")}` },
  { route: "app:/preview/[site]/landing-pages/[id]", state: "a landing page", as: "zed", url: async () => `/preview/zulu/landing-pages/${await idOf("landing_pages", "zulu", "manufacturing-north-atlanta")}` },

  /* -------------------------------------------------------------- a chair's site */
  { route: "site:/", state: "Modern, with co-chairs, one custom section of each kind and two rows of member videos", as: "visitor", url: at("zulu") },
  { route: "site:/", state: "Classic, with its one row of member videos", as: "visitor", url: at("yankee"), keep: CLASSIC_AS_DRAWN },
  { route: "site:/", state: "Classic, with one custom section of each kind and two rows of member videos", as: "visitor", url: at("whiskey"), keep: CLASSIC_AS_DRAWN },
  { route: "site:/", state: "Midnight, with one custom section of each kind and two rows of member videos", as: "visitor", url: at("xray") },
  { route: "site:/chair/[slug]", state: "a full chair page, in its own Classic design, with a picture beside the story", as: "visitor", url: at("zulu", "/chair/zed-chair") },
  { route: "site:/chair/[slug]", state: "on Midnight, with a round photo and the chair's video beside the story", as: "visitor", url: at("xray", "/chair/xia-cochair") },
  { route: "site:/", state: "a domain that shows one chair's own page, with little on it", as: "visitor", url: at("zia-cochair") },
  { route: "site:/contact", state: "the site's own", as: "visitor", url: at("zulu", "/contact") },
  { route: "site:/terms", state: "the site's own", as: "visitor", url: at("zulu", "/terms") },
  { route: "site:/privacy", state: "the site's own", as: "visitor", url: at("zulu", "/privacy") },
  { route: "site:/interview", state: "the form", as: "visitor", url: at("zulu", "/interview") },
  { route: "site:/interview", state: "with mistakes", as: "visitor", url: at("zulu", "/interview"), then: sendEmpty("Continue to pick a time") },
  { route: "site:/meetings/[slug]", state: "coming up, with its form", as: "visitor", url: at("zulu", "/meetings/zulu-coming") },
  { route: "site:/meetings/[slug]", state: "with mistakes", as: "visitor", url: at("zulu", "/meetings/zulu-coming"), then: sendEmpty("Request my seat") },
  { route: "site:/meetings/[slug]", state: "taken place: no form", as: "visitor", url: at("zulu", "/meetings/zulu-past") },
  { route: "site:/meetings/[slug]", state: "a Trusted Advisor meeting, with Other open for the profession and the industries", as: "visitor", url: at("zulu", "/meetings/zulu-advisors"), then: async (page) => {
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Profession", { exact: true }).selectOption({ label: "Other" });
    await page.getByRole("group", { name: "Industries you serve" }).getByLabel("Other", { exact: true }).check();
    await expect(page.getByLabel("Your profession")).toBeVisible();
    await expect(page.getByLabel("Other industries you serve")).toBeVisible();
  } },
  { route: "site:/meetings/[slug]", state: "a Trusted Advisor meeting, with mistakes", as: "visitor", url: at("zulu", "/meetings/zulu-advisors"), then: sendEmpty("Request my seat") },
  { route: "site:/meetings/[slug]", state: "never published: not found", as: "visitor", url: at("zulu", "/meetings/zulu-draft"), status: 404 },
  { route: "site:/speakers", state: "one speaker", as: "visitor", url: at("zulu", "/speakers") },
  { route: "site:/speakers/[slug]", state: "before the meeting", as: "visitor", url: at("zulu", "/speakers/sky-speaker") },
  { route: "site:/speakers/[slug]/edit", state: "locked: the code", as: "visitor", url: at("zulu", "/speakers/sky-speaker/edit") },
  { route: "site:/speakers/[slug]/edit", state: "the speaker's own page, after the code", as: "visitor", url: at("zulu", "/speakers/sky-speaker/edit"), then: enterCode },
  { route: "site:/speakers/[slug]/edit/preview", state: "the speaker's preview, after the code", as: "visitor", url: at("zulu", "/speakers/sky-speaker/edit"), then: async (page) => {
    await enterCode(page);
    await page.goto(at("zulu", "/speakers/sky-speaker/edit/preview"));
  } },
  { route: "site:/events/[slug]", state: "seats left, with its form", as: "visitor", url: at("zulu", "/events/zulu-summit") },
  { route: "site:/events/[slug]", state: "with mistakes", as: "visitor", url: at("zulu", "/events/zulu-summit"), then: sendEmpty("Register") },
  { route: "site:/events/[slug]", state: "switched off: not found", as: "visitor", url: at("yankee", "/events/zulu-summit"), status: 404 },
  { route: "site:/trusted-advisors", state: "one advisor", as: "visitor", url: at("zulu", "/trusted-advisors") },
  { route: "site:/trusted-advisors/[slug]", state: "an advisor's profile", as: "visitor", url: at("zulu", "/trusted-advisors/abe-abbott") },
  { route: "site:/for/[slug]", state: "a published landing page: the co-chairs together, a speaker, two rows of its own videos, and articles at the bottom", as: "visitor", url: at("zulu", "/for/manufacturing-north-atlanta") },
  { route: "site:/for/[slug]", state: "the co-chairs side by side, the co-chair first, in its own Classic design", as: "visitor", url: at("zulu", "/for/construction-north-atlanta") },
  { route: "site:/admin", state: "Login on a chair's site: sent on to sign in on the app's own address", as: "visitor", url: at("zulu", "/admin") },
  { route: "site:/[...path]", state: "an address that does not exist", as: "visitor", url: at("zulu", "/no-such-page"), status: 404 },

  /* -------------------------------------------------------------- a dashboard's own address */
  { route: "dashboard:/", state: "Chair Dashboard's landing page", as: "visitor", url: `${DASHBOARD_ADDRESS}/` },
  { route: "dashboard:/", state: "the request form, with mistakes", as: "visitor", url: `${DASHBOARD_ADDRESS}/`, then: async (page) => {
    await page.getByRole("checkbox", { name: "Other", exact: true }).check();
    await page.locator("form").getByRole("button", { name: "Request an invitation" }).click();
    await expect(page.getByText("Your request was not sent yet. Check the fields marked below.")).toBeVisible();
  } },
  { route: "dashboard:/[...path]", state: "an address that does not exist", as: "visitor", url: `${DASHBOARD_ADDRESS}/no-such-page`, status: 404 },
  { route: "dashboard:/terms", state: "the platform's Terms of Service, beside the landing page", as: "visitor", url: `${DASHBOARD_ADDRESS}/terms`, then: async (page) => {
    await expect(page.getByRole("heading", { level: 1, name: "Terms of Service" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "7. Plans, Add-Ons, and Payments" })).toBeVisible();
  } },
  { route: "dashboard:/privacy", state: "the platform's Privacy Policy, beside the landing page", as: "visitor", url: `${DASHBOARD_ADDRESS}/privacy` },

  /* -------------------------------------------------------------- the platform's own site */
  { route: "site:/of/[...path]", state: "a free chair's page, on the main site", as: "visitor", url: at("main", "/of/ga/savannah/chief-executive/vesna-free") },
  { route: "site:/of/[...path]", state: "a free chair's request form", as: "visitor", url: at("main", "/of/ga/savannah/chief-executive/vesna-free/interview") },
  { route: "site:/of/[...path]", state: "a free chair's request form, with mistakes", as: "visitor", url: at("main", "/of/ga/savannah/chief-executive/vesna-free/interview"), then: sendEmpty("Continue to pick a time") },
  { route: "site:/of/[...path]", state: "an area page: the chairs the super admin put on it", as: "visitor", url: at("main", "/of/ga/savannah") },
  { route: "site:/of/[...path]", state: "an area page that is not published: not found", as: "visitor", url: at("main", "/of/ga/savannah/chief-executive"), status: 404 },
  { route: "site:/of/[...path]", state: "an address nobody has: not found", as: "visitor", url: at("main", "/of/ga/savannah/chief-executive/nobody"), status: 404 },
  { route: "app:/dashboard/[site]/chair-page", state: "a free account: the page's address on the main site", as: "vesna", url: "/dashboard/vega/chair-page" },
  { route: "site:/", state: "the main site: Classic, with no chair on it", as: "visitor", url: at("main"), keep: CLASSIC_AS_DRAWN },
  { route: "site:/[...path]", state: "the main site has no list of chairs: not found", as: "visitor", url: at("main", "/chairs"), status: 404 },
  { route: "site:/interview", state: "the main site's form, asking for city and state", as: "visitor", url: at("main", "/interview") },
  { route: "site:/interview", state: "the main site's form, with mistakes", as: "visitor", url: at("main", "/interview"), then: sendEmpty("Send my request") },
  { route: "site:/contact", state: "the main site's own", as: "visitor", url: at("main", "/contact") },
];

async function enterCode(page: Page) {
  await page.getByLabel("Access code").fill(EVERY_PAGE.speakerCode);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Welcome/ })).toBeVisible();
}

/* ------------------------------------------------------------------ the inventory is whole */

function pageRoutes(): string[] {
  const root = path.resolve("src/app");
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name === "page.tsx") {
        const parts = path.relative(root, dir).split(path.sep).filter(Boolean);
        if (parts[0] === "(site)" && parts[1] === "dashboard-pages") found.push(`dashboard:/${parts.slice(3).join("/")}`);
        else if (parts[0] === "(site)") found.push(`site:/${parts.slice(3).join("/")}`);
        else found.push(`app:/${parts.filter((part) => !/^\(.*\)$/.test(part)).join("/")}`);
      }
    }
  };
  walk(root);
  return found.sort();
}

test("the inventory holds every page the app has, and nothing else", () => {
  const listed = [...new Set(VISITS.map((visit) => visit.route))].sort();
  const pages = pageRoutes();
  expect(pages.length).toBeGreaterThan(50);
  expect(pages.filter((route) => !listed.includes(route)), "pages missing from the inventory").toEqual([]);
  expect(listed.filter((route) => !pages.includes(route)), "inventory entries with no page").toEqual([]);
});

/* ------------------------------------------------------------------ the checks */

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"];

async function expectAccessible(page: Page, keep: Record<string, RegExp> = {}) {
  const options = { page } as unknown as ConstructorParameters<typeof AxeBuilder>[0];
  const results = await new AxeBuilder(options).withTags(WCAG).analyze();
  const summary = results.violations.flatMap((violation) =>
    violation.nodes
      .map((node) => node.target.join(" "))
      .filter((target) => !keep[violation.id]?.test(target))
      .map((target) => `${violation.id}: ${violation.help} (${target})`),
  );
  expect(summary, summary.join("\n")).toEqual([]);
}

/** Buttons, links and fields smaller than 24 by 24 pixels, leaving aside a link inside a sentence. */
async function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const visible = (element: Element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return rect.width > 1 && rect.height > 1 && style.visibility !== "hidden" && style.display !== "none";
    };
    const inSentence = (element: Element) => {
      if (getComputedStyle(element).display !== "inline") return false;
      const block = element.parentElement?.closest("p, li, dd, td, label, span, div, small, h1, h2, h3, h4, legend");
      const own = (element.textContent ?? "").trim();
      const around = (block?.textContent ?? "").replace(/\s+/g, " ").trim();
      return around.length > own.length + 3;
    };
    /**
     * The box a press lands on. A component may widen it, without moving
     * anything, with an empty ::before or ::after laid over the element.
     */
    const pressable = (element: Element) => {
      const rect = element.getBoundingClientRect();
      let { left, top, right, bottom } = rect;
      if (getComputedStyle(element).position !== "static") {
        for (const which of ["::before", "::after"]) {
          const style = getComputedStyle(element, which);
          if (style.content === "none" || style.position !== "absolute") continue;
          const [t, r, b, l] = [style.top, style.right, style.bottom, style.left].map((value) => (value.endsWith("px") ? parseFloat(value) : NaN));
          if ([t, r, b, l].some(Number.isNaN)) continue;
          top = Math.min(top, rect.top + t);
          left = Math.min(left, rect.left + l);
          right = Math.max(right, rect.right - r);
          bottom = Math.max(bottom, rect.bottom - b);
        }
      }
      return { left, top, right, bottom, width: right - left, height: bottom - top };
    };
    const area = (element: Element) => {
      const rect = pressable(element);
      // A box or a circle is the size of its label too: pressing the label works the same.
      if (element instanceof HTMLInputElement && (element.type === "checkbox" || element.type === "radio")) {
        const label = element.closest("label") ?? (element.id ? document.querySelector(`label[for="${CSS.escape(element.id)}"]`) : null);
        if (label) {
          const other = pressable(label);
          return { width: Math.max(rect.right, other.right) - Math.min(rect.left, other.left), height: Math.max(rect.bottom, other.bottom) - Math.min(rect.top, other.top) };
        }
      }
      return { width: rect.width, height: rect.height };
    };
    const targets = document.querySelectorAll(
      'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="switch"], [role="checkbox"], [role="radio"], [role="tab"], [role="link"]',
    );
    const small: string[] = [];
    for (const element of targets) {
      if (!visible(element) || inSentence(element)) continue;
      if ((element as HTMLElement).closest('[aria-hidden="true"], .sr-only')) continue;
      const { width, height } = area(element);
      if (width < 23.5 || height < 23.5) {
        const name = (element.getAttribute("aria-label") ?? element.textContent ?? "").trim().slice(0, 40);
        small.push(`${element.tagName.toLowerCase()}.${String(element.className).trim().replace(/\s+/g, ".")} "${name}" ${Math.round(width)}x${Math.round(height)}`);
      }
    }
    return small;
  });
}

/** Everything the keyboard can reach whose focus cannot be seen. */
async function hiddenFocus(page: Page): Promise<string[]> {
  // Keyboard first, so the browser shows focus the way it does for a keyboard user.
  await page.keyboard.press("Tab");
  return page.evaluate(() => {
    const look = (element: Element) => {
      const style = getComputedStyle(element);
      return {
        outline: style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 1 && style.outlineColor !== "rgba(0, 0, 0, 0)",
        shadow: style.boxShadow,
        border: `${style.borderTopColor} ${style.borderBottomColor} ${style.borderBottomWidth}`,
        background: style.backgroundColor,
        decoration: style.textDecorationLine,
      };
    };
    const focusable = [
      ...document.querySelectorAll(
        'a[href], button:not([disabled]), input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
      ),
    ].filter((element) => !(element as HTMLElement).closest("[inert], [aria-hidden='true']") && (element as HTMLElement).tabIndex >= 0);
    const missing: string[] = [];
    for (const element of focusable) {
      const rect = element.getBoundingClientRect();
      const hidden = rect.width <= 1 || rect.height <= 1;
      // A field hidden from sight shows its focus on the label drawn for it.
      const shown = hidden ? (element.closest("label") ?? (element.id ? document.querySelector(`label[for="${CSS.escape(element.id)}"]`) : null)) : element;
      if (!shown || (hidden && shown === element)) continue;
      if (getComputedStyle(shown).visibility === "hidden" || shown.getBoundingClientRect().width === 0) continue;
      (document.activeElement as HTMLElement | null)?.blur();
      const before = look(shown);
      (element as HTMLElement).focus();
      if (document.activeElement !== element) continue;
      const after = look(shown);
      const seen = after.outline || after.shadow !== before.shadow || after.border !== before.border || after.background !== before.background || after.decoration !== before.decoration;
      if (!seen) missing.push(`${element.tagName.toLowerCase()}.${String(element.className).trim().replace(/\s+/g, ".")} "${(element.getAttribute("aria-label") ?? element.textContent ?? "").trim().slice(0, 40)}"`);
    }
    (document.activeElement as HTMLElement | null)?.blur();
    return missing;
  });
}

/* ------------------------------------------------------------------ the walk */

test.beforeAll(async ({ request }) => {
  await removeOutreachLinks(e2eDb());
  await addOutreachLinks(e2eDb());
  await addBilling(e2eDb());
  await showDashboard(request);
});
test.afterAll(async () => {
  await removeOutreachLinks(e2eDb());
  await removeBilling(e2eDb());
  await resetDashboard();
});

const sessions = new Map<Person, Awaited<ReturnType<BrowserContext["storageState"]>>>();

/** Signs each person in once; every visit then starts from their saved session. */
async function sessionFor(browser: Browser, person: Person) {
  if (person === "visitor") return undefined;
  const saved = sessions.get(person);
  if (saved) return saved;
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(EMAILS[person]);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"));
  const state = await context.storageState();
  await context.close();
  sessions.set(person, state);
  return state;
}

for (const [label, size] of [
  ["390", phoneAt(390)],
  ["1440", { viewport: { width: 1440, height: 900 } }],
] as const) {
  test.describe(`every page at ${label} pixels wide`, () => {
    for (const visit of VISITS) {
      test(`${visit.route} (${visit.state})`, async ({ browser }) => {
        const context = await browser.newContext({
          ...size,
          baseURL: `http://localhost:${E2E_PORT}`,
          storageState: await sessionFor(browser, visit.as),
          // An address of the walk's own, so the forms it sends count against no other test's limit.
          extraHTTPHeaders: { "x-forwarded-for": label === "390" ? "198.51.100.251" : "198.51.100.252" },
        });
        const page = await context.newPage();
        try {
          const response = await page.goto(typeof visit.url === "string" ? visit.url : await visit.url());
          expect(response?.status(), "answer").toBe(visit.status ?? 200);
          if (visit.then) await visit.then(page);
          await page.evaluate(() => document.fonts.ready);

          expect(await page.title(), "a page title").not.toBe("");
          // A group's Vistage number is for the site's own team: never in what a visitor, an advisor or a co-host
          // is sent, whether in the text, the page's source, its title or its tags.
          if (OUTSIDERS.includes(visit.as)) {
            const sent = await page.content();
            for (const number of EVERY_PAGE.privateNumbers) expect(sent.includes(number), `Vistage number ${number} on the page`).toBe(false);
          }
          await expect(page.locator("h1"), "one main heading").toHaveCount(1);
          await expectAccessible(page, visit.keep);
          if (label === "390") {
            const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
            expect(overflow, "no sideways scroll").toBeLessThanOrEqual(1);
          }
          expect(await smallTargets(page), "targets smaller than 24 by 24 pixels").toEqual([]);
          expect(await hiddenFocus(page), "focus that cannot be seen").toEqual([]);
        } finally {
          await context.close();
        }
      });
    }
  });
}
