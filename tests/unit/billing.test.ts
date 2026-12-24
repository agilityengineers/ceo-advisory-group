import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Viewer } from "@/server/auth/viewer";

/** Plans, add-ons and what a chair site pays for, against the stand-in Stripe. */

const signedIn = vi.hoisted(() => ({ viewer: null as Viewer | null }));
vi.mock("@/server/auth/viewer", async (original) => ({ ...(await original<object>()), getViewer: async () => signedIn.viewer }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const { buyAddOnAction, choosePlanAction, manageBillingAction } = await import("@/features/add-ons/actions");
const admin = await import("@/features/admin/billing/store");
const { addPlanAction, attachStripeAction } = await import("@/features/admin/billing/actions");
const { holdingsOf, priceLine } = await import("@/features/billing/rules");
const { setAccountLevel } = await import("@/server/account-levels");
const { makeSiteContext } = await import("@/server/auth/guards");
const { finishCheckout, handleStripeEvent, holdingsFor, loadAccount, siteHasAddOn } = await import("@/server/billing");
const { ensureReferenceData } = await import("@/server/bootstrap");
const { platformDb, schema } = await import("@/server/db/client");
const { getSiteFeatures } = await import("@/server/features");
const { fakeAddPrice, fakeWorld, resetFakeWorld } = await import("@/server/services/fake-world");
const { fakePay, signedByStripe, stripeSignature } = await import("@/server/services/payments");
const { findSiteBySlug, forgetSiteCache } = await import("@/server/tenancy/sites");
const { makeMember, makeSite, makeUser, resetDatabase } = await import("./helpers");

const SECRET = "whsec_for_tests";
let owner: Viewer;
let addOns: Record<string, string>;
let growth: string;
let authority: string;
let eventCount = 0;

beforeEach(async () => {
  await resetDatabase();
  await ensureReferenceData();
  resetFakeWorld();
  forgetSiteCache();
  const user = await makeUser("owner@platform.test", { superAdmin: true });
  owner = { userId: user.id, email: user.email, name: "Owner", isSuperAdmin: true, memberships: [] };
  signedIn.viewer = owner;
  // As the owner would make them in Stripe: two plans and one add-on's price.
  fakeAddPrice("price_growth", 79500);
  fakeAddPrice("price_authority", 149700);
  fakeAddPrice("price_leads", 19700);
  await admin.addPlan(owner, { name: "Growth Track", note: "A steady newsroom.", priceId: "price_growth", givesFullAccount: true });
  await admin.addPlan(owner, { name: "Authority Track", note: "A high-output newsroom.", priceId: "price_authority", givesFullAccount: true });
  const rows = await platformDb().select().from(schema.addOns);
  addOns = Object.fromEntries(rows.map((row) => [row.name, row.id]));
  const plans = await platformDb().select().from(schema.plans);
  growth = plans.find((plan) => plan.name === "Growth Track")!.id;
  authority = plans.find((plan) => plan.name === "Authority Track")!.id;
  // The larger plan includes three add-ons. Premium Leads is paid for by itself.
  await admin.savePlan(owner, authority, { name: "Authority Track", note: "A high-output newsroom.", offered: true, givesFullAccount: true, addOnIds: [addOns["Insta Newsletter"], addOns["Smart Scheduler"]] });
  await admin.setAddOnPrice(owner, addOns["Premium Leads"], "price_leads");
});

/** A chair site with its chair signed in. */
async function chairSite(slug: string, level: "free" | "paid" | "complimentary" = "free") {
  const site = await makeSite(slug);
  if (level !== "complimentary") await setAccountLevel({ siteId: site.id, level, actorUserId: owner.userId, how: "by_hand" });
  const { user, member } = await makeMember(site.id, "chair", `chair@${slug}.test`);
  const viewer: Viewer = { userId: user.id, email: user.email, name: "Cal Chair", isSuperAdmin: false, memberships: [{ siteId: site.id, siteSlug: slug, siteName: site.name, role: "chair", memberId: member.id, capabilities: null, fullAccess: false }] };
  const context = async (as: Viewer = viewer) => makeSiteContext(as, (await findSiteBySlug(slug))!, await getSiteFeatures(site.id))!;
  return { site, viewer, context };
}
const levelOf = async (slug: string) => (await findSiteBySlug(slug))!.accountLevel;

/** Sends an event as Stripe would: signed, about one object. */
async function stripeSays(type: string, object: Record<string, unknown>, id = `evt_${(eventCount += 1)}`) {
  const body = JSON.stringify({ id, type, data: { object } });
  return handleStripeEvent(body, stripeSignature(body, SECRET));
}
/** A chair chooses, pays on Stripe's page, and Stripe says so. */
async function enrol(slug: string, action: () => Promise<{ ok: boolean; url?: string; message?: string }>) {
  const started = await action();
  if (!started.ok || !started.url) throw new Error(started.message ?? "not started");
  const sessionId = new URL(started.url).searchParams.get("paid")!;
  const subscription = fakePay(sessionId);
  const site = (await findSiteBySlug(slug))!;
  expect(await stripeSays("checkout.session.completed", { id: sessionId, subscription: subscription.id, customer: subscription.customerId, client_reference_id: site.id })).toBe(200);
  return { sessionId, subscription };
}

describe("a message from Stripe", () => {
  it("is believed only when Stripe signed it, not long ago", () => {
    const body = '{"id":"evt_1"}';
    const now = new Date("2027-01-05T12:00:00Z");
    const header = stripeSignature(body, SECRET, now);
    expect(signedByStripe(body, header, SECRET, now)).toBe(true);
    // A changed body, another secret, an old message, and no header at all.
    expect(signedByStripe('{"id":"evt_2"}', header, SECRET, now)).toBe(false);
    expect(signedByStripe(body, header, "whsec_other", now)).toBe(false);
    expect(signedByStripe(body, header, SECRET, new Date(now.getTime() + 6 * 60 * 1000))).toBe(false);
    expect(signedByStripe(body, null, SECRET, now)).toBe(false);
    expect(signedByStripe(body, header, "", now)).toBe(false);
    // While a secret is being changed Stripe sends two signatures: one that matches is enough. Other schemes never count.
    const [t, v1] = header.split(",");
    expect(signedByStripe(body, `${t},v1=${"0".repeat(64)},${v1}`, SECRET, now)).toBe(true);
    expect(signedByStripe(body, `${t},v0=${v1.slice(3)}`, SECRET, now)).toBe(false);
    expect(signedByStripe(body, `${v1}`, SECRET, now)).toBe(false);
  });

  it("is refused unsigned, and acted on once however often it is sent", async () => {
    const { site } = await chairSite("alpha");
    const body = JSON.stringify({ id: "evt_x", type: "customer.subscription.updated", data: { object: { id: "sub_unknown" } } });
    expect(await handleStripeEvent(body, "t=1,v1=bad")).toBe(400);
    expect(await handleStripeEvent("not json", stripeSignature("not json", SECRET))).toBe(400);
    // About a subscription no chair site is tied to: thanked, and nothing changes.
    expect(await handleStripeEvent(body, stripeSignature(body, SECRET))).toBe(200);
    expect(await handleStripeEvent(body, stripeSignature(body, SECRET))).toBe(200);
    expect(await platformDb().select().from(schema.paymentEvents)).toHaveLength(1);
    expect(await platformDb().select().from(schema.siteSubscriptions)).toEqual([]);
    expect(await levelOf("alpha")).toBe("free");
    expect(site.id).toBeTruthy();
  });
});

describe("what is on offer", () => {
  it("reads a price as Stripe has it, and refuses one that cannot be charged each month", async () => {
    expect([priceLine({ amount: 79500, currency: "usd", every: "month", everyCount: 1 }), priceLine({ amount: 149700, currency: "usd", every: "month", everyCount: 1 })]).toEqual(["$795 a month", "$1,497 a month"]);
    expect([priceLine({ amount: 954000, currency: "usd", every: "year", everyCount: 1 }), priceLine({ amount: 4999, currency: "usd", every: "month", everyCount: 3 })]).toEqual(["$9,540 a year", "$49.99 every 3 months"]);
    fakeAddPrice("price_once", 5000, null);
    fakeAddPrice("price_old", 5000, "month", false);
    const add = (priceId: string) => admin.addPlan(owner, { name: "Another", note: "", priceId, givesFullAccount: true });
    await expect(add("price_nobody")).rejects.toThrow("Stripe has no price with that id");
    await expect(add("price_once")).rejects.toMatchObject({ errors: { priceId: expect.stringContaining("not a fixed amount charged again") } });
    await expect(add("price_old")).rejects.toMatchObject({ errors: { priceId: expect.stringContaining("archived") } });
    await expect(add("sk_live_oops")).rejects.toMatchObject({ errors: { priceId: expect.stringContaining("starts with price_") } });
    await expect(add("price_growth")).rejects.toMatchObject({ errors: { priceId: "A plan or an add-on already uses that price." } });
    expect(await platformDb().select().from(schema.plans)).toHaveLength(2);
  });

  it("is the super admin's alone to change", async () => {
    const { viewer, site } = await chairSite("alpha");
    await expect(admin.loadBilling(viewer)).rejects.toThrow();
    await expect(admin.addPlan(viewer, { name: "Mine", note: "", priceId: "price_growth", givesFullAccount: true })).rejects.toThrow();
    await expect(admin.setAddOnChoice(viewer, { siteId: site.id, addOnId: addOns["Premium Leads"], choice: "include" })).rejects.toThrow();
    await expect(admin.attachStripe(viewer, { siteId: site.id, stripeId: "sub_x" })).rejects.toThrow();
    signedIn.viewer = viewer;
    expect(await addPlanAction({ name: "Mine", note: "", priceId: "price_growth", givesFullAccount: true })).toMatchObject({ ok: false });
    expect(await attachStripeAction(site.id, "sub_x")).toMatchObject({ ok: false });
  });

  it("a free chair is shown the plans with what each includes, and no price the platform made up", async () => {
    const { context } = await chairSite("alpha");
    const account = await loadAccount(await context());
    expect(account).toMatchObject({ ready: true, mayBuy: true, level: "free", plan: null, hasBilling: false });
    expect(account.plans).toEqual([
      { id: growth, name: "Growth Track", note: "A steady newsroom.", price: "$795 a month", includes: [] },
      { id: authority, name: "Authority Track", note: "A high-output newsroom.", price: "$1,497 a month", includes: ["Insta Newsletter", "Smart Scheduler"] },
    ]);
    expect(account.addOns[addOns["Premium Leads"]]).toEqual({ held: "none", label: "", price: "$197 a month", canBuy: true });
    expect(account.addOns[addOns["Insta Newsletter"]]).toEqual({ held: "none", label: "", price: null, canBuy: false });
    // A plan taken off offer is not shown.
    await admin.savePlan(owner, growth, { name: "Growth Track", note: "", offered: false, givesFullAccount: true, addOnIds: [] });
    expect((await loadAccount(await context())).plans.map((plan) => plan.name)).toEqual(["Authority Track"]);
  });
});

describe("a chair pays", () => {
  it("on Stripe's page, and the account becomes a full one, with what the plan includes", async () => {
    const { viewer, context, site } = await chairSite("alpha");
    signedIn.viewer = viewer;
    const { subscription } = await enrol("alpha", () => choosePlanAction("alpha", authority));
    expect(await levelOf("alpha")).toBe("paid");
    expect((await findSiteBySlug("alpha"))!.accountLevelBy).toBe("payment");
    expect(fakeWorld().stripe.checkouts[Object.keys(fakeWorld().stripe.checkouts)[0]]).toMatchObject({ priceIds: ["price_authority"], reference: site.id, email: "chair@alpha.test" });

    const account = await loadAccount(await context());
    expect(account.plan).toMatchObject({ name: "Authority Track", price: "$1,497 a month", endsOn: null });
    expect(account.plan!.renewsOn).toBeTruthy();
    expect([account.plans, account.hasBilling]).toEqual([[], true]);
    expect(account.addOns[addOns["Insta Newsletter"]]).toMatchObject({ held: "plan", label: "Included in your plan", canBuy: false });
    expect(account.addOns[addOns["Premium Leads"]]).toMatchObject({ held: "none", price: "$197 a month", canBuy: true });
    expect([await siteHasAddOn(site.id, addOns["Smart Scheduler"]), await siteHasAddOn(site.id, addOns["Premium Leads"])]).toEqual([true, false]);

    // The team is told once, so they can set the chair up.
    const told = fakeWorld().sent.filter((mail) => mail.subject.includes("enrolled"));
    expect(told).toMatchObject([{ to: "owner@platform.test", subject: `${site.name} enrolled: Authority Track ($1,497 a month)` }]);
    await stripeSays("customer.subscription.updated", { id: subscription.id });
    expect(fakeWorld().sent.filter((mail) => mail.subject.includes("enrolled"))).toHaveLength(1);
    // A second plan is not offered to a site that has one.
    expect(await choosePlanAction("alpha", growth)).toEqual({ ok: false, message: "Your site already has a plan. Use Manage billing to change it." });
    expect(await manageBillingAction("alpha")).toMatchObject({ ok: true, url: expect.stringContaining("billing=opened") });
  });

  it("an add-on by itself, which changes nothing else about the account", async () => {
    const { viewer, site } = await chairSite("alpha");
    signedIn.viewer = viewer;
    await enrol("alpha", () => buyAddOnAction("alpha", addOns["Premium Leads"]));
    expect(await levelOf("alpha")).toBe("free");
    expect(await siteHasAddOn(site.id, addOns["Premium Leads"])).toBe(true);
    expect((await holdingsFor(site.id)).addOns[addOns["Premium Leads"]]).toBe("bought");
    expect(await buyAddOnAction("alpha", addOns["Premium Leads"])).toEqual({ ok: false, message: "Your site already has that add-on." });
    expect(await buyAddOnAction("alpha", addOns["Insta Newsletter"])).toEqual({ ok: false, message: "That add-on cannot be bought here. Use Ask about this." });
    // Then a plan as well: one customer in Stripe, two subscriptions here.
    await enrol("alpha", () => choosePlanAction("alpha", growth));
    expect(await levelOf("alpha")).toBe("paid");
    const rows = await platformDb().select().from(schema.siteSubscriptions);
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((row) => row.stripeCustomerId)).size).toBe(1);
  });

  it("back from Stripe before Stripe's own message: the account is right at once, and only for the site that paid", async () => {
    const alpha = await chairSite("alpha");
    const bravo = await chairSite("bravo");
    signedIn.viewer = alpha.viewer;
    const started = await choosePlanAction("alpha", growth);
    const sessionId = new URL((started as { url: string }).url).searchParams.get("paid")!;
    expect(await finishCheckout(await alpha.context(), sessionId)).toBe("waiting");
    fakePay(sessionId);
    // Somebody else's checkout does nothing for this site.
    expect(await finishCheckout(await bravo.context(), sessionId)).toBe("nothing");
    expect(await levelOf("bravo")).toBe("free");
    expect(await finishCheckout(await alpha.context(), sessionId)).toBe("paid");
    expect(await levelOf("alpha")).toBe("paid");
    expect(await finishCheckout(await alpha.context(), "no such session")).toBe("nothing");
  });

  it("only a chair of the site, as themselves", async () => {
    const { site, viewer, context } = await chairSite("alpha");
    const { user: helperUser, member: helper } = await makeMember(site.id, "assistant", "amy@alpha.test", ["addons.view"]);
    const assistant: Viewer = { userId: helperUser.id, email: helperUser.email, name: "Amy", isSuperAdmin: false, memberships: [{ siteId: site.id, siteSlug: "alpha", siteName: site.name, role: "assistant", memberId: helper.id, capabilities: ["addons.view"], fullAccess: false }] };
    for (const as of [assistant, owner, { ...viewer, impersonatedBy: { userId: owner.userId, name: "Owner", email: owner.email } } as Viewer, null]) {
      signedIn.viewer = as;
      expect(await choosePlanAction("alpha", growth), as?.name ?? "nobody").toMatchObject({ ok: false });
      expect(await buyAddOnAction("alpha", addOns["Premium Leads"])).toMatchObject({ ok: false });
    }
    expect((await loadAccount(await context(assistant))).mayBuy).toBe(false);
    expect(fakeWorld().calls.filter((call) => call.startsWith("stripe.checkout"))).toEqual([]);
  });
});

describe("a payment ends", () => {
  it("the account becomes a free one again, and nothing the chair made is lost", async () => {
    const { viewer, context, site } = await chairSite("alpha");
    signedIn.viewer = viewer;
    const { subscription } = await enrol("alpha", () => choosePlanAction("alpha", authority));
    const inStripe = fakeWorld().stripe.subscriptions[subscription.id];
    // Cancelled, with time left that was paid for: still a full account, and the chair is told when it ends.
    inStripe.cancelAtPeriodEnd = true;
    await stripeSays("customer.subscription.updated", { id: subscription.id });
    expect(await levelOf("alpha")).toBe("paid");
    expect((await loadAccount(await context())).plan).toMatchObject({ renewsOn: null, endsOn: expect.any(String) });
    // A failed payment that Stripe is still trying: nothing is taken away yet.
    inStripe.status = "past_due";
    await stripeSays("customer.subscription.updated", { id: subscription.id });
    expect(await levelOf("alpha")).toBe("paid");
    // Ended.
    inStripe.status = "canceled";
    await stripeSays("customer.subscription.deleted", { id: subscription.id });
    expect(await levelOf("alpha")).toBe("free");
    expect(await siteHasAddOn(site.id, addOns["Insta Newsletter"])).toBe(false);
    const account = await loadAccount(await context());
    expect([account.plan, account.plans.length, account.hasBilling]).toEqual([null, 2, true]);
  });

  it("never takes away a level the super admin gave", async () => {
    for (const [slug, level] of [["comp", "complimentary"], ["hand", "paid"]] as const) {
      const { viewer } = await chairSite(slug, level);
      signedIn.viewer = viewer;
      const { subscription } = await enrol(slug, () => buyAddOnAction(slug, addOns["Premium Leads"]));
      fakeWorld().stripe.subscriptions[subscription.id].status = "canceled";
      await stripeSays("customer.subscription.deleted", { id: subscription.id });
      expect(await levelOf(slug), slug).toBe(level);
    }
    // And a chair who paid, then was given a complimentary account, keeps it when the payment ends.
    const { viewer } = await chairSite("both");
    signedIn.viewer = viewer;
    const { subscription } = await enrol("both", () => choosePlanAction("both", growth));
    const site = (await findSiteBySlug("both"))!;
    await setAccountLevel({ siteId: site.id, level: "complimentary", actorUserId: owner.userId, how: "by_hand" });
    fakeWorld().stripe.subscriptions[subscription.id].status = "canceled";
    await stripeSays("customer.subscription.deleted", { id: subscription.id });
    expect(await levelOf("both")).toBe("complimentary");
  });
});

describe("the super admin's own controls", () => {
  it("includes an add-on for one chair, or holds one back, whatever they pay for", async () => {
    const { viewer, site, context } = await chairSite("alpha");
    signedIn.viewer = viewer;
    await enrol("alpha", () => choosePlanAction("alpha", authority));
    const leads = addOns["Premium Leads"];
    const newsletter = addOns["Insta Newsletter"];
    await admin.setAddOnChoice(owner, { siteId: site.id, addOnId: leads, choice: "include" });
    await admin.setAddOnChoice(owner, { siteId: site.id, addOnId: newsletter, choice: "hold" });
    const account = await loadAccount(await context());
    expect(account.addOns[leads]).toEqual({ held: "given", label: "Included for you", price: "$197 a month", canBuy: false });
    expect(account.addOns[newsletter]).toMatchObject({ held: "held_back", label: "", canBuy: false });
    expect([await siteHasAddOn(site.id, leads), await siteHasAddOn(site.id, newsletter)]).toEqual([true, false]);
    // Back to what they pay for.
    await admin.setAddOnChoice(owner, { siteId: site.id, addOnId: leads, choice: "plan" });
    await admin.setAddOnChoice(owner, { siteId: site.id, addOnId: newsletter, choice: "plan" });
    expect([await siteHasAddOn(site.id, leads), await siteHasAddOn(site.id, newsletter)]).toEqual([false, true]);
    const view = (await admin.loadBilling(owner)).sites.find((one) => one.siteId === site.id)!;
    expect(view).toMatchObject({ level: "paid", levelBy: "payment", plan: "Authority Track", subscriptions: [{ status: "active", note: "Paid", what: "Authority Track", byHand: false }] });
  });

  it("ties a chair who paid another way to their Stripe subscription, by its id or the customer's", async () => {
    const alpha = await chairSite("alpha");
    const bravo = await chairSite("bravo");
    // Paid for outside this platform: Stripe has it, this platform has never heard of it.
    const stripe = fakeWorld().stripe;
    stripe.customers.push("cus_outside", "cus_empty");
    stripe.subscriptions.sub_outside = { id: "sub_outside", customerId: "cus_outside", status: "active", priceIds: ["price_authority", "price_leads"], periodEnd: new Date(Date.now() + 86400000), cancelAtPeriodEnd: false };
    for (const [id, message] of [["nonsense", "Paste a subscription id"], ["sub_nobody", "Stripe has no subscription with that id."], ["cus_nobody", "Stripe has no customer with that id"], ["cus_empty", "That customer has no subscription in Stripe."]] as const) {
      await expect(admin.attachStripe(owner, { siteId: alpha.site.id, stripeId: id }), id).rejects.toThrow(message);
    }
    expect(await admin.attachStripe(owner, { siteId: alpha.site.id, stripeId: "cus_outside" })).toEqual({ attached: 1 });
    expect(await levelOf("alpha")).toBe("paid");
    expect((await holdingsFor(alpha.site.id)).addOns[addOns["Premium Leads"]]).toBe("bought");
    expect((await admin.loadBilling(owner)).sites.find((one) => one.siteId === alpha.site.id)!.subscriptions).toMatchObject([{ id: "sub_outside", byHand: true, what: "Authority Track, Premium Leads" }]);
    // One subscription pays for one chair site.
    await expect(admin.attachStripe(owner, { siteId: bravo.site.id, stripeId: "sub_outside" })).rejects.toThrow("already pays for another chair site");
    // From then on it follows Stripe like any other, and can be let go.
    stripe.subscriptions.sub_outside.status = "canceled";
    await admin.checkWithStripe(owner, alpha.site.id);
    expect(await levelOf("alpha")).toBe("free");
    stripe.subscriptions.sub_outside.status = "active";
    await stripeSays("customer.subscription.updated", { id: "sub_outside" });
    expect(await levelOf("alpha")).toBe("paid");
    await admin.detachSubscription(owner, { siteId: alpha.site.id, subscriptionId: "sub_outside" });
    expect(await levelOf("alpha")).toBe("free");
    expect(await platformDb().select().from(schema.siteSubscriptions)).toEqual([]);
  });

  it("a plan a chair pays for cannot be removed, only taken off offer; one that stops giving a full account takes the level with it", async () => {
    const { viewer } = await chairSite("alpha");
    signedIn.viewer = viewer;
    await enrol("alpha", () => choosePlanAction("alpha", growth));
    await expect(admin.removePlan(owner, growth)).rejects.toThrow("A chair pays for Growth Track.");
    await admin.removePlan(owner, authority);
    expect((await platformDb().select().from(schema.plans)).map((plan) => plan.name)).toEqual(["Growth Track"]);
    await admin.savePlan(owner, growth, { name: "Growth Track", note: "", offered: true, givesFullAccount: false, addOnIds: [] });
    expect(await levelOf("alpha")).toBe("free");
    await admin.savePlan(owner, growth, { name: "Growth Track", note: "", offered: true, givesFullAccount: true, addOnIds: [] });
    expect(await levelOf("alpha")).toBe("paid");
  });
});

describe("the rules by themselves", () => {
  it("the super admin's word comes first, then what is paid for, then what the plan includes", () => {
    const base = {
      plans: [{ id: "p1", stripePriceId: "price_a", givesFullAccount: true }],
      planAddOns: [{ planId: "p1", addOnId: "x" }, { planId: "p1", addOnId: "y" }],
      addOnPrices: [{ addOnId: "y", stripePriceId: "price_y" }, { addOnId: "z", stripePriceId: "price_z" }],
      addOnIds: ["x", "y", "z", "w"],
    };
    expect(holdingsOf({ ...base, subscriptions: [{ status: "active", priceIds: ["price_a", "price_y"] }], choices: [] })).toEqual({ planId: "p1", fullAccount: true, addOns: { x: "plan", y: "bought", z: "none", w: "none" } });
    expect(holdingsOf({ ...base, subscriptions: [{ status: "active", priceIds: ["price_a"] }], choices: [{ addOnId: "x", included: false }, { addOnId: "w", included: true }] }).addOns).toEqual({ x: "held_back", y: "plan", z: "none", w: "given" });
    // Ended, or never finished: nothing is held.
    for (const status of ["canceled", "unpaid", "incomplete", "incomplete_expired", "paused"]) {
      expect(holdingsOf({ ...base, subscriptions: [{ status, priceIds: ["price_a", "price_z"] }], choices: [] }), status).toMatchObject({ planId: null, fullAccount: false, addOns: { x: "none", z: "none" } });
    }
    expect(eq).toBeTypeOf("function");
  });
});
