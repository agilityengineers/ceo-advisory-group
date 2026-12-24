import { createHmac } from "node:crypto";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { acceptDialogs, e2eDb, expectAccessible, expectNoSidewaysScroll, open, phoneAt, sidebarLinks, signIn } from "./helpers";

/**
 * Paying for a plan and an add-on, from the super admin putting them on
 * offer to a chair paying, Stripe saying so, and the super admin stepping
 * in by hand. Stripe is the stand-in: nothing here reaches the real one.
 * Not drawn: the screens are built from the shared parts. The site is
 * this file's own. Runs in order.
 */
test.describe.configure({ mode: "serial" });

const SECRET = "whsec_for_e2e";
const service = async (request: APIRequestContext, data: Record<string, unknown>) => {
  const response = await request.post("/api/test-services", { data });
  expect(response.ok()).toBe(true);
  return response.json();
};
type Checkout = { id: string; priceIds: string[]; subscriptionId: string | null };
const checkouts = async (request: APIRequestContext) => Object.values(((await (await request.get("/api/test-services")).json()) as { stripe: { checkouts: Record<string, Checkout> } }).stripe.checkouts);
/** Sends an event as Stripe would: signed with the endpoint's secret. */
async function stripeSays(request: APIRequestContext, type: string, object: Record<string, unknown>, signed = true) {
  const body = JSON.stringify({ id: `evt_e2e_${Date.now()}_${Math.random().toString(36).slice(2)}`, type, data: { object } });
  const t = Math.floor(Date.now() / 1000);
  const signature = `t=${t},v1=${createHmac("sha256", signed ? SECRET : "whsec_somebody_else").update(`${t}.${body}`).digest("hex")}`;
  return (await request.post("/api/stripe/webhook", { data: body, headers: { "content-type": "application/json", "stripe-signature": signature } })).status();
}

let siteId = "";
const account = (page: Page) => page.getByRole("region", { name: "Your account" });
const card = (page: Page, name: string) => page.locator(`[data-add-on="${name}"]`);
const chairAccount = (page: Page) => page.locator('details[data-site="Tamarack CEO Group"]');

test.beforeAll(async ({ request }) => {
  const db = e2eDb();
  const one = async (sql: string, values: unknown[]) => (await db.query(sql, values)).rows[0].id as string;
  siteId = await one("insert into sites (slug, name, account_level) values ('tamarack', 'Tamarack CEO Group', 'free') returning id", []);
  await db.query("insert into site_email_settings (site_id) values ($1)", [siteId]);
  const user = await one("insert into users (email, first_name, last_name) values ('tess@e2e.test', 'Tess', 'Tamar') returning id", []);
  const member = await one("insert into site_members (site_id, user_id, role) values ($1, $2, 'chair') returning id", [siteId, user]);
  await db.query("insert into chair_profiles (site_id, member_id, first_name, last_name) values ($1, $2, 'Tess', 'Tamar')", [siteId, member]);
  await db.query("insert into chair_pages (site_id, member_id, mode, slug, story) values ($1, $2, 'own', 'tess-tamar', 'Tess ran a company for twenty years.')", [siteId, member]);
  // The prices, as the owner would make them in Stripe.
  await service(request, { action: "stripe-price", id: "price_e2eGrowth", amount: 79500 });
  await service(request, { action: "stripe-price", id: "price_e2eAuthority", amount: 149700 });
  await service(request, { action: "stripe-price", id: "price_e2eLeads", amount: 19700 });
  await service(request, { action: "stripe-price", id: "price_e2eOnce", amount: 5000, every: null });
});

test.afterAll(async () => {
  // Plans and prices are the platform's own: leave none for the files that follow.
  await e2eDb().query("truncate table payment_events, site_add_on_choices, site_subscriptions, add_on_prices, plan_add_ons, plans");
});

test("the super admin puts plans on offer, checked with Stripe, and says what each includes", async ({ page }) => {
  await signIn(page, "owner@e2e.test");
  await open(page, "/admin/billing");
  await expect(page.getByRole("heading", { level: 1, name: "Plans & billing" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Stripe" })).toContainText("Connected");
  const plans = page.getByRole("region", { name: "Plans", exact: true });
  await expect(plans).toContainText("No plans yet.");

  // A price Stripe does not have, and one that is not charged each month, are refused before anything is kept.
  await plans.getByLabel("Plan name").fill("Growth Track");
  await plans.getByLabel("Stripe price id").fill("price_nobodyHasThis");
  await plans.getByRole("button", { name: "Add plan" }).click();
  await expect(plans.getByRole("alert")).toContainText("Stripe has no price with that id.");
  await plans.getByLabel("Stripe price id").fill("price_e2eOnce");
  await plans.getByRole("button", { name: "Add plan" }).click();
  await expect(plans.getByRole("alert")).toContainText("not a fixed amount charged again each month or year");

  await plans.getByLabel("Stripe price id").fill("price_e2eGrowth");
  await plans.getByLabel("A sentence about it").fill("A steady newsroom.");
  await plans.getByRole("button", { name: "Add plan" }).click();
  const growth = plans.getByRole("group", { name: "Growth Track" });
  await expect(growth).toContainText("$795 a month");
  await plans.getByLabel("Plan name").last().fill("Authority Track");
  await plans.getByLabel("Stripe price id").fill("price_e2eAuthority");
  await plans.getByRole("button", { name: "Add plan" }).click();
  const authority = plans.getByRole("group", { name: "Authority Track" });
  await expect(authority).toContainText("$1,497 a month");

  // The larger plan includes two add-ons. Premium Leads is paid for by itself.
  await authority.getByRole("checkbox", { name: "Insta Newsletter" }).check();
  await authority.getByRole("checkbox", { name: "Smart Scheduler" }).check();
  await authority.getByRole("button", { name: "Save Authority Track" }).click();
  await expect(plans.getByRole("group", { name: "Authority Track" }).getByRole("checkbox", { name: "Insta Newsletter" })).toBeChecked();
  const prices = page.getByRole("region", { name: "Add-on prices" });
  const leads = prices.getByRole("row", { name: /^Premium Leads/ });
  await leads.getByLabel("Stripe price id for Premium Leads").fill("price_e2eLeads");
  await leads.getByRole("button", { name: "Save price: Premium Leads" }).click();
  await expect(prices.getByRole("row", { name: /^Premium Leads/ })).toContainText("$197 a month");
  await expect(prices.getByRole("row", { name: /^Insta Newsletter/ })).toContainText("Listed only");

  await expect(chairAccount(page).locator("summary")).toContainText("Free");
  await expectAccessible(page);
});

test("the screen fits a phone", async ({ browser }) => {
  const context = await browser.newContext(phoneAt(390));
  const page = await context.newPage();
  await signIn(page, "owner@e2e.test");
  await open(page, "/admin/billing");
  await chairAccount(page).locator("summary").click();
  await expectNoSidewaysScroll(page);
  await expectAccessible(page);
  await signIn(page, "tess@e2e.test");
  await open(page, "/dashboard/tamarack/add-ons");
  await expect(account(page).locator("[data-plan]")).toHaveCount(2);
  await expectNoSidewaysScroll(page);
  await expectAccessible(page);
  await context.close();
});

test("a free chair chooses a plan, pays on Stripe's page, and has a full account", async ({ page, request }) => {
  await signIn(page, "tess@e2e.test");
  await open(page, "/dashboard/tamarack/add-ons");
  expect(await sidebarLinks(page)).toEqual(["Profile & integrations", "Chair page", "Guests & leads", "Add-ons"]);
  await expect(account(page).locator("[data-plan]")).toHaveCount(2);
  await expect(account(page).locator('[data-plan="Growth Track"]')).toContainText("$795 a month");
  await expect(account(page).locator('[data-plan="Growth Track"]')).toContainText("A full account.");
  await expect(account(page).locator('[data-plan="Authority Track"]')).toContainText("A full account, with Insta Newsletter and Smart Scheduler included.");
  await expect(account(page)).toContainText("No card is ever typed into this dashboard.");
  await expect(card(page, "Premium Leads")).toContainText("$197 a month");
  await expect(card(page, "Insta Newsletter").getByRole("button", { name: /Add to my account: Insta Newsletter/ })).toHaveCount(0);

  // The stand-in has no paying page: the chair comes straight back, with the payment still to come.
  await account(page).getByRole("button", { name: "Choose Authority Track, $1,497 a month" }).click();
  await page.waitForURL(/add-ons\?thanks=waiting$/);
  await expect(account(page).getByRole("status").first()).toContainText("Stripe is finishing your payment.");
  const [made] = await checkouts(request);
  expect(made.priceIds).toEqual(["price_e2eAuthority"]);

  // They pay. A message nobody signed changes nothing; Stripe's own does.
  const { subscription } = await service(request, { action: "stripe-pay", session: made.id });
  const event = { id: made.id, subscription: subscription.id, customer: subscription.customerId, client_reference_id: siteId };
  expect(await stripeSays(request, "checkout.session.completed", event, false)).toBe(400);
  await open(page, "/dashboard/tamarack/add-ons");
  await expect(account(page).locator("[data-plan]")).toHaveCount(2);
  expect(await stripeSays(request, "checkout.session.completed", event)).toBe(200);

  await open(page, "/dashboard/tamarack/add-ons");
  await expect(account(page)).toContainText("Authority Track, $1,497 a month");
  await expect(account(page)).toContainText("Your next payment is on");
  await expect(account(page).locator("[data-plan]")).toHaveCount(0);
  expect(await sidebarLinks(page)).toContain("Front page");
  await expect(card(page, "Insta Newsletter")).toContainText("Included in your plan");
  await expect(card(page, "Smart Scheduler")).toContainText("Included in your plan");
  await expectAccessible(page);

  // An add-on by itself. This time they are back after paying, and the screen is right at once.
  await card(page, "Premium Leads").getByRole("button", { name: "Add to my account: Premium Leads, $197 a month" }).click();
  await page.waitForURL(/add-ons\?thanks=waiting$/);
  const second = (await checkouts(request)).find((one) => one.priceIds[0] === "price_e2eLeads")!;
  await service(request, { action: "stripe-pay", session: second.id });
  await page.goto(`/dashboard/tamarack/add-ons?paid=${second.id}`);
  await page.waitForURL(/add-ons\?thanks=paid$/);
  await expect(account(page).getByRole("status").first()).toContainText("Your payment went through");
  await expect(card(page, "Premium Leads")).toContainText("Added to your account");
  await expect(card(page, "Premium Leads").getByRole("button", { name: /Add to my account: Premium Leads/ })).toHaveCount(0);

  await account(page).getByRole("button", { name: "Manage billing" }).click();
  await page.waitForURL(/billing=opened/);
});

test("the super admin sees the account, changes an add-on for this chair, and the account follows Stripe", async ({ page, request }) => {
  acceptDialogs(page);
  await signIn(page, "owner@e2e.test");
  await open(page, "/admin/billing");
  const mine = chairAccount(page);
  await expect(mine.locator("summary")).toContainText("Paid, by payment · Authority Track");
  await mine.locator("summary").click();
  await expect(mine.locator(".bl-subs li")).toHaveCount(2);
  await expect(mine.getByRole("row", { name: /^Insta Newsletter/ })).toContainText("Their plan includes it");
  await expect(mine.getByRole("row", { name: /^Premium Leads/ })).toContainText("They pay for it");

  // Held back for this chair, whatever their plan includes.
  await mine.getByLabel("Smart Scheduler for Tamarack CEO Group").selectOption("hold");
  await expect(mine.getByRole("row", { name: /^Smart Scheduler/ })).toContainText("Held back by you");
  await mine.getByLabel("Call Flow Tracker for Tamarack CEO Group").selectOption("include");
  await expect(mine.getByRole("row", { name: /^Call Flow Tracker/ })).toContainText("Included by you");
  await expectAccessible(page);

  // The plan ends in Stripe. Asked, the platform finds out, and the account is a free one again.
  const plan = (await checkouts(request)).find((one) => one.priceIds[0] === "price_e2eAuthority")!;
  await service(request, { action: "stripe-subscription", id: plan.subscriptionId, status: "canceled" });
  await mine.getByRole("button", { name: "Check with Stripe: Tamarack CEO Group" }).click();
  await expect(mine.locator("summary")).toContainText("Free");
  await expect(mine.locator("summary")).not.toContainText("Authority Track");

  // A chair who paid another way: tied to their subscription by hand.
  await service(request, { action: "stripe-subscription", id: "sub_e2e_outside", customerId: "cus_e2e_outside", priceIds: ["price_e2eGrowth"] });
  await mine.getByLabel("Attach a Stripe subscription or customer").fill("sub_nobody");
  await mine.getByRole("button", { name: "Attach to Tamarack CEO Group" }).click();
  await expect(mine.getByRole("alert")).toContainText("Stripe has no subscription with that id.");
  await mine.getByLabel("Attach a Stripe subscription or customer").fill("cus_e2e_outside");
  await mine.getByRole("button", { name: "Attach to Tamarack CEO Group" }).click();
  await expect(mine.locator("summary")).toContainText("Paid, by payment · Growth Track");
  await expect(mine.locator(".bl-subs")).toContainText("attached by you");
});

test("the chair's screen follows: the plan attached by hand, what was held back, and what was included", async ({ page, request }) => {
  await signIn(page, "tess@e2e.test");
  await open(page, "/dashboard/tamarack/add-ons");
  await expect(account(page)).toContainText("Growth Track, $795 a month");
  await expect(card(page, "Call Flow Tracker")).toContainText("Included for you");
  // Held back, and hidden from chairs who do not have it: it is not listed at all.
  await expect(card(page, "Smart Scheduler")).toHaveCount(0);
  await expect(card(page, "Insta Newsletter")).not.toContainText("Included");
  expect(await sidebarLinks(page)).toContain("Front page");

  // It ends, and Stripe says so itself. A free account again, with the plans back on offer and nothing lost.
  await service(request, { action: "stripe-subscription", id: "sub_e2e_outside", status: "canceled" });
  expect(await stripeSays(request, "customer.subscription.deleted", { id: "sub_e2e_outside" })).toBe(200);
  await open(page, "/dashboard/tamarack/add-ons");
  expect(await sidebarLinks(page)).toEqual(["Profile & integrations", "Chair page", "Guests & leads", "Add-ons"]);
  await expect(account(page)).toContainText("You have a free account");
  await expect(account(page).locator("[data-plan]")).toHaveCount(2);
  await expect(card(page, "Premium Leads")).toContainText("Added to your account");
  const kept = await e2eDb().query("select story from chair_pages where site_id = $1", [siteId]);
  expect(kept.rows[0].story).toBe("Tess ran a company for twenty years.");
});
