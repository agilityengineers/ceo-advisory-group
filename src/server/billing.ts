import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { HELD_LABEL, hasAddOn, holdingsOf, isLive, priceLine, type AddOnHeld, type Holdings } from "@/features/billing/rules";
import { setAccountLevel } from "@/server/account-levels";
import { recordAudit } from "@/server/audit";
import { NotAllowedError, type SiteContext } from "@/server/auth/guards";
import { platformDb, schema } from "@/server/db/client";
import { env, superAdminEmails } from "@/server/env";
import { appOrigin } from "@/server/invite-links";
import { logError, logWarning } from "@/server/log";
import { sendEmail } from "@/server/services/email";
import { payments, PaymentsError, paymentsReady, signedByStripe, type StripeSubscription } from "@/server/services/payments";

/**
 * What a chair site pays for, and what that gives it.
 *
 * Stripe is where the truth about a payment is. This file keeps a copy of
 * each subscription that belongs to a chair site (`site_subscriptions`),
 * brought up to date from Stripe itself whenever Stripe says something
 * changed, whenever a chair comes back from paying, and whenever the
 * super admin asks. Nothing here trusts what an event says beyond the id
 * it names: events can arrive late, twice and out of order.
 *
 * From those copies, the plans, what each plan includes and the super
 * admin's own choices, `holdingsFor` says what one site has, and
 * `settleLevel` makes the site's account level follow: a live plan makes
 * a free account a paid one, and a plan that ends takes back only a level
 * a payment gave. A complimentary account is never touched.
 */

export class BillingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BillingError";
  }
}

/* ---------- what a site has ---------- */

async function catalogue() {
  const db = platformDb();
  const [plans, planAddOns, addOnPrices, addOns] = await Promise.all([
    db.select().from(schema.plans).orderBy(asc(schema.plans.sort), asc(schema.plans.createdAt)),
    db.select().from(schema.planAddOns),
    db.select().from(schema.addOnPrices),
    db.select({ id: schema.addOns.id, name: schema.addOns.name }).from(schema.addOns).orderBy(asc(schema.addOns.sort), asc(schema.addOns.name)),
  ]);
  return { plans, planAddOns, addOnPrices, addOns };
}

/** What one chair site has: its plan, whether that gives a full account, and each add-on. */
export async function holdingsFor(siteId: string): Promise<Holdings & { subscriptions: (typeof schema.siteSubscriptions.$inferSelect)[] }> {
  const db = platformDb();
  const [all, subscriptions, choices] = await Promise.all([
    catalogue(),
    db.select().from(schema.siteSubscriptions).where(eq(schema.siteSubscriptions.ownerSiteId, siteId)).orderBy(asc(schema.siteSubscriptions.createdAt)),
    db.select().from(schema.siteAddOnChoices).where(eq(schema.siteAddOnChoices.ownerSiteId, siteId)),
  ]);
  return { ...holdingsOf({ subscriptions, plans: all.plans, planAddOns: all.planAddOns, addOnPrices: all.addOnPrices, choices, addOnIds: all.addOns.map((addOn) => addOn.id) }), subscriptions };
}

/** True when the chair site has this add-on, however it came by it. */
export async function siteHasAddOn(siteId: string, addOnId: string): Promise<boolean> {
  return hasAddOn((await holdingsFor(siteId)).addOns[addOnId] ?? "none");
}

/**
 * Makes the site's account level follow what it pays for. A live plan
 * that gives a full account makes a free account a paid one. When no such
 * plan is left, the account goes back to free only if a payment had made
 * it paid: a level the super admin set by hand, and every complimentary
 * account, stays as it is.
 */
export async function settleLevel(siteId: string): Promise<void> {
  const [site] = await platformDb().select().from(schema.sites).where(eq(schema.sites.id, siteId)).limit(1);
  if (!site || site.kind !== "chair") return;
  const { fullAccount } = await holdingsFor(siteId);
  if (fullAccount && site.accountLevel === "free") await setAccountLevel({ siteId, level: "paid", actorUserId: null, how: "payment" });
  else if (!fullAccount && site.accountLevel === "paid" && site.accountLevelBy === "payment") await setAccountLevel({ siteId, level: "free", actorUserId: null, how: "payment" });
}

/* ---------- keeping the copy true ---------- */

/**
 * Brings one subscription's copy up to date from what Stripe says now.
 * `siteId` says whose it is the first time it is seen: from the checkout's
 * own reference, or from the super admin attaching it. Returns the site it
 * belongs to, or null when nobody's.
 */
export async function syncSubscription(live: StripeSubscription, siteId?: string | null, attachedByUserId?: string | null): Promise<string | null> {
  const db = platformDb();
  const [known] = await db.select().from(schema.siteSubscriptions).where(eq(schema.siteSubscriptions.stripeSubscriptionId, live.id)).limit(1);
  const owner = known?.ownerSiteId ?? siteId ?? null;
  // A subscription Stripe tells us about that no chair site is tied to: somebody else's business.
  if (!owner) return null;
  const facts = { stripeCustomerId: live.customerId, status: live.status, priceIds: live.priceIds, periodEnd: live.periodEnd, cancelAtPeriodEnd: live.cancelAtPeriodEnd, updatedAt: new Date() };
  const wasLive = known ? isLive(known.status) : false;
  const before = new Set(known?.priceIds ?? []);
  if (known) await db.update(schema.siteSubscriptions).set(facts).where(eq(schema.siteSubscriptions.stripeSubscriptionId, live.id));
  else {
    await db
      .insert(schema.siteSubscriptions)
      .values({ stripeSubscriptionId: live.id, ownerSiteId: owner, attachedByUserId: attachedByUserId ?? null, ...facts })
      .onConflictDoUpdate({ target: schema.siteSubscriptions.stripeSubscriptionId, set: facts });
  }
  await settleLevel(owner);
  // The team hears once about what is new and paid for, so they can set the chair up.
  const fresh = isLive(live.status) ? live.priceIds.filter((priceId) => !wasLive || !before.has(priceId)) : [];
  if (fresh.length > 0) await announce(owner, fresh).catch((error) => logWarning("Could not announce a payment", error));
  return owner;
}

/** Tells the super admin what a chair site now pays for. */
async function announce(siteId: string, priceIds: string[]): Promise<void> {
  const db = platformDb();
  const [[site], all] = await Promise.all([db.select().from(schema.sites).where(eq(schema.sites.id, siteId)).limit(1), catalogue()]);
  if (!site) return;
  const names = [
    ...all.plans.filter((plan) => priceIds.includes(plan.stripePriceId)).map((plan) => `${plan.name} (${priceLine(plan)})`),
    ...all.addOnPrices.filter((row) => priceIds.includes(row.stripePriceId)).map((row) => `${all.addOns.find((addOn) => addOn.id === row.addOnId)?.name ?? "An add-on"} (${priceLine(row)})`),
  ];
  if (names.length === 0) return;
  const text = [`${site.name} now pays for:`, "", ...names.map((name) => `- ${name}`), "", "See Plans & billing in the dashboard for their account."].join("\n");
  for (const to of superAdminEmails()) {
    await sendEmail({ siteId, kind: "payment_started", to, sender: "noreply", subject: `${site.name} enrolled: ${names[0]}`, text });
  }
  await recordAudit({ siteId, actorUserId: null, action: "payment.started", targetType: "site", targetId: siteId, metadata: { priceIds } });
}

/** Asks Stripe about every subscription the site is known to have, and about its customers' others. */
export async function resyncSite(siteId: string): Promise<void> {
  const rows = await platformDb().select().from(schema.siteSubscriptions).where(eq(schema.siteSubscriptions.ownerSiteId, siteId));
  for (const row of rows) {
    const live = await payments().subscription(row.stripeSubscriptionId);
    if (live) await syncSubscription(live);
  }
  await settleLevel(siteId);
}

/* ---------- Stripe's events ---------- */

type StripeEvent = { id?: unknown; type?: unknown; data?: { object?: Record<string, unknown> } };
const idIn = (value: unknown): string | null => (typeof value === "string" && value ? value : value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string" ? (value as { id: string }).id : null);

/**
 * Takes one event from Stripe. `body` is the request exactly as it came;
 * `signature` is its Stripe-Signature header. Answers with the HTTP status
 * to give: 400 for anything not signed by Stripe, 200 otherwise, including
 * for an event already acted on.
 */
export async function handleStripeEvent(body: string, signature: string | null, now: Date = new Date()): Promise<number> {
  const secret = env().STRIPE_WEBHOOK_SECRET ?? "";
  if (!signedByStripe(body, signature, secret, now)) return 400;
  let event: StripeEvent;
  try {
    event = JSON.parse(body) as StripeEvent;
  } catch {
    return 400;
  }
  const id = typeof event.id === "string" ? event.id : "";
  const type = typeof event.type === "string" ? event.type : "";
  const object = event.data?.object ?? {};
  if (!id || !type) return 400;
  try {
    // One event, acted on once.
    const first = await platformDb().insert(schema.paymentEvents).values({ id, type }).onConflictDoNothing().returning({ id: schema.paymentEvents.id });
    if (first.length === 0) return 200;
    if (type === "checkout.session.completed") {
      const subscriptionId = idIn(object.subscription);
      const live = subscriptionId ? await payments().subscription(subscriptionId) : null;
      // Whose it is comes from the reference this platform put on the checkout, checked against a real chair site.
      const reference = typeof object.client_reference_id === "string" ? object.client_reference_id : null;
      if (live) await syncSubscription(live, await chairSiteId(reference));
    } else if (type.startsWith("customer.subscription.")) {
      const subscriptionId = idIn(object.id);
      const live = subscriptionId ? await payments().subscription(subscriptionId) : null;
      if (live) await syncSubscription(live);
    }
    return 200;
  } catch (error) {
    // Not acted on: let Stripe send it again.
    await platformDb().delete(schema.paymentEvents).where(eq(schema.paymentEvents.id, id)).catch(() => undefined);
    logError("A Stripe event could not be handled", error);
    return 500;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function chairSiteId(reference: string | null): Promise<string | null> {
  if (!reference || !UUID.test(reference)) return null;
  const [site] = await platformDb().select({ id: schema.sites.id }).from(schema.sites).where(and(eq(schema.sites.id, reference), eq(schema.sites.kind, "chair"))).limit(1);
  return site?.id ?? null;
}

/* ---------- a chair's own screen ---------- */

export type PlanOffer = { id: string; name: string; note: string; price: string; includes: string[] };
export type AddOnOffer = { held: AddOnHeld; label: string; price: string | null; canBuy: boolean };
export type AccountView = {
  /** Something can be bought here: the platform has its Stripe keys. */
  ready: boolean;
  /** This person may buy for the site: a chair, a co-chair or an assistant with Full access, as themselves. */
  mayBuy: boolean;
  level: "free" | "paid" | "complimentary";
  /** The plan the site is enrolled in, with where its payment stands. */
  plan: { name: string; price: string; note: string; endsOn: string | null; renewsOn: string | null } | null;
  /** The plans on offer, for a site with no plan. */
  plans: PlanOffer[];
  /** The site has paid through Stripe before, so it has a billing page there. */
  hasBilling: boolean;
  addOns: Record<string, AddOnOffer>;
};

const mayBuyFor = (context: SiteContext) => context.actsAsChair && !context.viewer.impersonatedBy && !context.actingAsSuperAdmin;

export async function loadAccount(context: SiteContext): Promise<AccountView> {
  const { site } = context;
  const [all, held] = await Promise.all([catalogue(), holdingsFor(site.id)]);
  const ready = paymentsReady();
  const mayBuy = mayBuyFor(context);
  const plan = all.plans.find((one) => one.id === held.planId) ?? null;
  const paying = plan ? held.subscriptions.find((row) => isLive(row.status) && row.priceIds.includes(plan.stripePriceId)) : undefined;
  const day = (at: Date | null | undefined) => (at ? new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: site.timeZone }).format(at) : null);
  const addOns: Record<string, AddOnOffer> = {};
  for (const addOn of all.addOns) {
    const how = held.addOns[addOn.id] ?? "none";
    const price = all.addOnPrices.find((row) => row.addOnId === addOn.id);
    addOns[addOn.id] = { held: how, label: HELD_LABEL[how], price: price ? priceLine(price) : null, canBuy: ready && mayBuy && Boolean(price) && how === "none" };
  }
  return {
    ready,
    mayBuy,
    level: site.accountLevel,
    plan: plan ? { name: plan.name, price: priceLine(plan), note: paying?.status === "past_due" ? "A payment failed. Stripe is trying your card again." : "", endsOn: paying?.cancelAtPeriodEnd ? day(paying.periodEnd) : null, renewsOn: paying && !paying.cancelAtPeriodEnd ? day(paying.periodEnd) : null } : null,
    plans: plan
      ? []
      : all.plans
          .filter((one) => one.offered)
          .map((one) => ({ id: one.id, name: one.name, note: one.note, price: priceLine(one), includes: all.planAddOns.filter((row) => row.planId === one.id).flatMap((row) => all.addOns.find((addOn) => addOn.id === row.addOnId)?.name ?? []) })),
    hasBilling: held.subscriptions.length > 0,
    addOns,
  };
}

const NOT_YOURS = "Only a chair of this site can pay for it, signed in as themselves.";
const NOT_READY = "Paying here is not set up yet. Use Ask about upgrading and the team will be in touch.";

/**
 * Starts paying for a plan or an add-on: makes the page on Stripe and
 * gives back its address. Nothing is charged here, and no card is ever
 * typed into this platform.
 */
export async function startCheckout(context: SiteContext, wanted: { planId: string } | { addOnId: string }): Promise<string> {
  if (!mayBuyFor(context)) throw new NotAllowedError(NOT_YOURS);
  if (!paymentsReady()) throw new BillingError(NOT_READY);
  const { site, viewer } = context;
  const [all, held] = await Promise.all([catalogue(), holdingsFor(site.id)]);
  let priceId: string;
  if ("planId" in wanted) {
    const plan = all.plans.find((one) => one.id === wanted.planId && one.offered);
    if (!plan) throw new BillingError("That plan is no longer offered. Refresh the page to see what is.");
    if (held.planId) throw new BillingError("Your site already has a plan. Use Manage billing to change it.");
    priceId = plan.stripePriceId;
  } else {
    const price = all.addOnPrices.find((row) => row.addOnId === wanted.addOnId);
    if (!price) throw new BillingError("That add-on cannot be bought here. Use Ask about this.");
    if (hasAddOn(held.addOns[wanted.addOnId] ?? "none")) throw new BillingError("Your site already has that add-on.");
    priceId = price.stripePriceId;
  }
  const back = `${appOrigin()}/dashboard/${site.slug}/add-ons`;
  const made = await payments().startCheckout({
    priceIds: [priceId],
    reference: site.id,
    email: viewer.email,
    customerId: held.subscriptions[0]?.stripeCustomerId ?? null,
    successUrl: `${back}?paid={CHECKOUT_SESSION_ID}`,
    cancelUrl: back,
  });
  await recordAudit({ siteId: site.id, actorUserId: viewer.userId, action: "payment.checkout_started", targetType: "site", targetId: site.id, metadata: { priceId } });
  return made.url;
}

/**
 * The chair is back from Stripe's page. Asks Stripe what came of that
 * checkout, so the account is right at once and does not wait for
 * Stripe's own message. A checkout made for another site changes nothing.
 */
export async function finishCheckout(context: SiteContext, sessionId: string): Promise<"paid" | "waiting" | "nothing"> {
  if (!paymentsReady() || !/^[A-Za-z0-9_-]{6,200}$/.test(sessionId)) return "nothing";
  try {
    const made = await payments().checkout(sessionId);
    if (!made || made.reference !== context.site.id) return "nothing";
    if (!made.complete || !made.subscriptionId) return "waiting";
    const live = await payments().subscription(made.subscriptionId);
    if (!live) return "waiting";
    await syncSubscription(live, context.site.id);
    return isLive(live.status) ? "paid" : "waiting";
  } catch (error) {
    if (!(error instanceof PaymentsError)) logError("Reading a checkout on the way back", error);
    return "waiting";
  }
}

/** Stripe's own page for the site's card, invoices and cancelling. */
export async function billingPage(context: SiteContext): Promise<string> {
  if (!mayBuyFor(context)) throw new NotAllowedError(NOT_YOURS);
  const { subscriptions } = await holdingsFor(context.site.id);
  const customerId = subscriptions[0]?.stripeCustomerId;
  if (!customerId || !paymentsReady()) throw new BillingError("Your site has no billing page yet.");
  return payments().portal(customerId, `${appOrigin()}/dashboard/${context.site.slug}/add-ons`);
}

/** The subscriptions of many sites, for the super admin's list. */
export async function subscriptionsOfSites(siteIds: string[]) {
  if (siteIds.length === 0) return [];
  return platformDb().select().from(schema.siteSubscriptions).where(inArray(schema.siteSubscriptions.ownerSiteId, siteIds));
}
