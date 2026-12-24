import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { holdingsOf, priceLine, statusNote, type AddOnHeld } from "@/features/billing/rules";
import { recordAudit } from "@/server/audit";
import { NotAllowedError } from "@/server/auth/guards";
import type { Viewer } from "@/server/auth/viewer";
import { resyncSite, settleLevel, syncSubscription } from "@/server/billing";
import { platformDb, schema } from "@/server/db/client";
import { appOrigin } from "@/server/invite-links";
import { payments, paymentsReady } from "@/server/services/payments";
import { primaryAddress } from "@/server/tenancy/sites";

/**
 * The super admin's side of billing: the plans on offer, what each
 * includes, what an add-on costs by itself, and each chair site's
 * account. Every function checks for the super admin itself.
 *
 * A price is never typed in here. The super admin makes it in Stripe and
 * pastes its id; the platform asks Stripe what it is before keeping it.
 */

export class BillingAdminError extends Error {
  constructor(
    message: string,
    readonly errors: Record<string, string> = {},
  ) {
    super(message);
    this.name = "BillingAdminError";
  }
}

type Admin = Pick<Viewer, "userId" | "isSuperAdmin">;
function assertSuperAdmin(viewer: Pick<Viewer, "isSuperAdmin">) {
  if (!viewer.isSuperAdmin) throw new NotAllowedError();
}

export type PlanView = { id: string; name: string; note: string; priceId: string; price: string; givesFullAccount: boolean; offered: boolean; addOnIds: string[] };
export type AddOnPriceView = { addOnId: string; name: string; priceId: string | null; price: string | null };
export type SiteAccountView = {
  siteId: string;
  name: string;
  address: string;
  level: "free" | "paid" | "complimentary";
  levelBy: "hand" | "payment";
  plan: string | null;
  subscriptions: { id: string; customerId: string; status: string; note: string; ends: string | null; cancelling: boolean; byHand: boolean; what: string }[];
  /** For each add-on: how the site holds it, and the super admin's own choice ("plan" for none). */
  addOns: { addOnId: string; held: AddOnHeld; choice: "plan" | "include" | "hold" }[];
};
export type BillingView = {
  ready: boolean;
  /** Where Stripe must send its events. */
  webhookAddress: string;
  plans: PlanView[];
  addOns: AddOnPriceView[];
  sites: SiteAccountView[];
};

export async function loadBilling(viewer: Pick<Viewer, "isSuperAdmin">): Promise<BillingView> {
  assertSuperAdmin(viewer);
  const db = platformDb();
  const [plans, planAddOns, addOnPrices, addOns, sites, subscriptions, choices] = await Promise.all([
    db.select().from(schema.plans).orderBy(asc(schema.plans.sort), asc(schema.plans.createdAt)),
    db.select().from(schema.planAddOns),
    db.select().from(schema.addOnPrices),
    db.select({ id: schema.addOns.id, name: schema.addOns.name }).from(schema.addOns).orderBy(asc(schema.addOns.sort), asc(schema.addOns.name)),
    db.select().from(schema.sites).where(eq(schema.sites.kind, "chair")).orderBy(asc(schema.sites.name)),
    db.select().from(schema.siteSubscriptions).orderBy(asc(schema.siteSubscriptions.createdAt)),
    db.select().from(schema.siteAddOnChoices),
  ]);
  const nameOfPrice = (priceId: string) =>
    plans.find((plan) => plan.stripePriceId === priceId)?.name ?? addOns.find((addOn) => addOn.id === addOnPrices.find((row) => row.stripePriceId === priceId)?.addOnId)?.name ?? "A price this platform does not list";
  const day = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });
  return {
    ready: paymentsReady(),
    webhookAddress: `${appOrigin()}/api/stripe/webhook`,
    plans: plans.map((plan) => ({ id: plan.id, name: plan.name, note: plan.note, priceId: plan.stripePriceId, price: priceLine(plan), givesFullAccount: plan.givesFullAccount, offered: plan.offered, addOnIds: planAddOns.filter((row) => row.planId === plan.id).map((row) => row.addOnId) })),
    addOns: addOns.map((addOn) => {
      const price = addOnPrices.find((row) => row.addOnId === addOn.id);
      return { addOnId: addOn.id, name: addOn.name, priceId: price?.stripePriceId ?? null, price: price ? priceLine(price) : null };
    }),
    sites: await Promise.all(
      sites.map(async (site) => {
        const mine = subscriptions.filter((row) => row.ownerSiteId === site.id);
        const myChoices = choices.filter((row) => row.ownerSiteId === site.id);
        const held = holdingsOf({ subscriptions: mine, plans, planAddOns, addOnPrices, choices: myChoices, addOnIds: addOns.map((addOn) => addOn.id) });
        return {
          siteId: site.id,
          name: site.name,
          address: await primaryAddress(site),
          level: site.accountLevel,
          levelBy: site.accountLevelBy,
          plan: plans.find((plan) => plan.id === held.planId)?.name ?? null,
          subscriptions: mine.map((row) => ({
            id: row.stripeSubscriptionId,
            customerId: row.stripeCustomerId,
            status: row.status,
            note: statusNote(row.status),
            ends: row.periodEnd ? day.format(row.periodEnd) : null,
            cancelling: row.cancelAtPeriodEnd,
            byHand: row.attachedByUserId !== null,
            what: row.priceIds.map(nameOfPrice).join(", ") || "Nothing",
          })),
          addOns: addOns.map((addOn) => {
            const choice = myChoices.find((row) => row.addOnId === addOn.id);
            return { addOnId: addOn.id, held: held.addOns[addOn.id] ?? "none", choice: choice ? (choice.included ? ("include" as const) : ("hold" as const)) : ("plan" as const) };
          }),
        };
      }),
    ),
  };
}

/** Asks Stripe what a price is, and refuses one that cannot be charged each month or year. */
async function checkedPrice(priceId: string) {
  const id = priceId.trim();
  if (!/^price_[A-Za-z0-9_]+$/.test(id)) throw new BillingAdminError("Check the field marked below.", { priceId: "Paste the price's id from Stripe. It starts with price_." });
  if (!paymentsReady()) throw new BillingAdminError("Stripe is not connected yet, so the price cannot be checked.", { priceId: "Add the Stripe keys first." });
  const price = await payments().price(id);
  if (!price.active) throw new BillingAdminError("Check the field marked below.", { priceId: "That price is archived in Stripe. Use one that is active." });
  if (price.amount === null || !price.every) throw new BillingAdminError("Check the field marked below.", { priceId: "That price is not a fixed amount charged again each month or year. Make a recurring price in Stripe." });
  return { stripePriceId: price.id, amount: price.amount, currency: price.currency, every: price.every, everyCount: price.everyCount };
}

function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth += 1) {
    if ((current as { code?: string }).code === "23505") return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/** "Add plan": checked with Stripe before it is kept. */
export async function addPlan(viewer: Admin, input: { name: string; note: string; priceId: string; givesFullAccount: boolean }): Promise<void> {
  assertSuperAdmin(viewer);
  const name = input.name.trim().slice(0, 80);
  if (name.length < 2) throw new BillingAdminError("Check the field marked below.", { name: "Enter the plan's name." });
  const price = await checkedPrice(input.priceId);
  try {
    await platformDb().transaction(async (tx) => {
      const count = (await tx.select({ id: schema.plans.id }).from(schema.plans)).length;
      const [plan] = await tx.insert(schema.plans).values({ name, note: input.note.trim().slice(0, 300), ...price, givesFullAccount: input.givesFullAccount, sort: count, createdByUserId: viewer.userId }).returning();
      await recordAudit({ actorUserId: viewer.userId, action: "plan.added", targetType: "plan", targetId: plan.id, metadata: { name, priceId: price.stripePriceId } }, tx);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new BillingAdminError("Check the field marked below.", { priceId: "A plan or an add-on already uses that price." });
    throw error;
  }
}

/** A plan's wording, whether it is offered, and the add-ons it includes. Its price is its own: a new price is a new plan. */
export async function savePlan(viewer: Admin, planId: string, input: { name: string; note: string; offered: boolean; givesFullAccount: boolean; addOnIds: string[] }): Promise<void> {
  assertSuperAdmin(viewer);
  const name = input.name.trim().slice(0, 80);
  if (name.length < 2) throw new BillingAdminError("Enter the plan's name.");
  const affected = await platformDb().transaction(async (tx) => {
    const [plan] = await tx.select().from(schema.plans).where(eq(schema.plans.id, planId)).for("update");
    if (!plan) throw new BillingAdminError("That plan no longer exists.");
    const known = new Set((await tx.select({ id: schema.addOns.id }).from(schema.addOns)).map((row) => row.id));
    const addOnIds = [...new Set(input.addOnIds)].filter((id) => known.has(id));
    await tx.update(schema.plans).set({ name, note: input.note.trim().slice(0, 300), offered: input.offered, givesFullAccount: input.givesFullAccount }).where(eq(schema.plans.id, planId));
    await tx.delete(schema.planAddOns).where(eq(schema.planAddOns.planId, planId));
    if (addOnIds.length > 0) await tx.insert(schema.planAddOns).values(addOnIds.map((addOnId) => ({ planId, addOnId })));
    await recordAudit({ actorUserId: viewer.userId, action: "plan.saved", targetType: "plan", targetId: planId, metadata: { name, offered: input.offered, addOns: addOnIds.length } }, tx);
    // Every site that pays for it: whether the plan gives a full account may have just changed.
    const rows = await tx.select().from(schema.siteSubscriptions);
    return [...new Set(rows.filter((row) => row.priceIds.includes(plan.stripePriceId)).map((row) => row.ownerSiteId))];
  });
  for (const siteId of affected) await settleLevel(siteId);
}

/** Takes a plan away. Refused while a chair pays for it: take it off offer instead. */
export async function removePlan(viewer: Admin, planId: string): Promise<void> {
  assertSuperAdmin(viewer);
  await platformDb().transaction(async (tx) => {
    const [plan] = await tx.select().from(schema.plans).where(eq(schema.plans.id, planId)).for("update");
    if (!plan) return;
    const paying = (await tx.select().from(schema.siteSubscriptions)).some((row) => row.priceIds.includes(plan.stripePriceId) && row.status !== "canceled");
    if (paying) throw new BillingAdminError(`A chair pays for ${plan.name}. Take it off offer instead: the chairs it has keep it.`);
    await tx.delete(schema.plans).where(eq(schema.plans.id, planId));
    await recordAudit({ actorUserId: viewer.userId, action: "plan.removed", targetType: "plan", targetId: planId, metadata: { name: plan.name } }, tx);
  });
}

/** What an add-on costs by itself: a Stripe price id, or "" to list it only, as before. */
export async function setAddOnPrice(viewer: Admin, addOnId: string, priceId: string): Promise<void> {
  assertSuperAdmin(viewer);
  const db = platformDb();
  const [addOn] = await db.select({ id: schema.addOns.id, name: schema.addOns.name }).from(schema.addOns).where(eq(schema.addOns.id, addOnId)).limit(1);
  if (!addOn) throw new BillingAdminError("That add-on no longer exists.");
  if (!priceId.trim()) {
    await db.delete(schema.addOnPrices).where(eq(schema.addOnPrices.addOnId, addOnId));
    await recordAudit({ actorUserId: viewer.userId, action: "add_on.price_removed", targetType: "add_on", targetId: addOnId, metadata: { name: addOn.name } });
    return;
  }
  const price = await checkedPrice(priceId);
  try {
    await db.insert(schema.addOnPrices).values({ addOnId, ...price }).onConflictDoUpdate({ target: schema.addOnPrices.addOnId, set: price });
  } catch (error) {
    if (isUniqueViolation(error)) throw new BillingAdminError("Check the field marked below.", { priceId: "A plan or another add-on already uses that price." });
    throw error;
  }
  await recordAudit({ actorUserId: viewer.userId, action: "add_on.price_set", targetType: "add_on", targetId: addOnId, metadata: { name: addOn.name, priceId: price.stripePriceId } });
}

/** The super admin's own word on one add-on for one chair site: include it, hold it back, or leave it to their plan. */
export async function setAddOnChoice(viewer: Admin, input: { siteId: string; addOnId: string; choice: "plan" | "include" | "hold" }): Promise<void> {
  assertSuperAdmin(viewer);
  const db = platformDb();
  const [[site], [addOn]] = await Promise.all([
    db.select({ id: schema.sites.id }).from(schema.sites).where(and(eq(schema.sites.id, input.siteId), eq(schema.sites.kind, "chair"))).limit(1),
    db.select({ id: schema.addOns.id, name: schema.addOns.name }).from(schema.addOns).where(eq(schema.addOns.id, input.addOnId)).limit(1),
  ]);
  if (!site || !addOn) throw new BillingAdminError("That chair site or add-on no longer exists.");
  if (input.choice === "plan") {
    await db.delete(schema.siteAddOnChoices).where(and(eq(schema.siteAddOnChoices.ownerSiteId, input.siteId), eq(schema.siteAddOnChoices.addOnId, input.addOnId)));
  } else {
    const row = { included: input.choice === "include", setByUserId: viewer.userId, setAt: new Date() };
    await db.insert(schema.siteAddOnChoices).values({ ownerSiteId: input.siteId, addOnId: input.addOnId, ...row }).onConflictDoUpdate({ target: [schema.siteAddOnChoices.ownerSiteId, schema.siteAddOnChoices.addOnId], set: row });
  }
  await recordAudit({ siteId: input.siteId, actorUserId: viewer.userId, action: "add_on.choice_set", targetType: "add_on", targetId: input.addOnId, metadata: { name: addOn.name, choice: input.choice } });
}

/**
 * Ties a chair site to a payment made outside this platform's own
 * checkout: a Stripe subscription (sub_...), or a Stripe customer
 * (cus_...), in which case every subscription that customer has. The
 * platform asks Stripe for each one, and the account follows.
 */
export async function attachStripe(viewer: Admin, input: { siteId: string; stripeId: string }): Promise<{ attached: number }> {
  assertSuperAdmin(viewer);
  const stripeId = input.stripeId.trim();
  const [site] = await platformDb().select().from(schema.sites).where(and(eq(schema.sites.id, input.siteId), eq(schema.sites.kind, "chair"))).limit(1);
  if (!site) throw new BillingAdminError("That chair site no longer exists.");
  if (!paymentsReady()) throw new BillingAdminError("Stripe is not connected yet.");
  if (!/^(sub|cus)_[A-Za-z0-9_]+$/.test(stripeId)) throw new BillingAdminError("Paste a subscription id (it starts with sub_) or a customer id (it starts with cus_) from Stripe.");
  const found = stripeId.startsWith("sub_") ? [await payments().subscription(stripeId)].flatMap((one) => one ?? []) : await payments().subscriptionsOf(stripeId);
  if (found.length === 0) throw new BillingAdminError(stripeId.startsWith("sub_") ? "Stripe has no subscription with that id." : "That customer has no subscription in Stripe.");
  // One subscription pays for one chair site.
  const taken = await platformDb().select().from(schema.siteSubscriptions);
  const elsewhere = found.find((one) => taken.some((row) => row.stripeSubscriptionId === one.id && row.ownerSiteId !== site.id));
  if (elsewhere) throw new BillingAdminError("That subscription already pays for another chair site. Detach it there first.");
  for (const live of found) await syncSubscription(live, site.id, viewer.userId);
  await recordAudit({ siteId: site.id, actorUserId: viewer.userId, action: "payment.attached", targetType: "site", targetId: site.id, metadata: { stripeId, subscriptions: found.length } });
  return { attached: found.length };
}

/** Lets go of one subscription. Nothing changes in Stripe: the chair is still charged until it is cancelled there. */
export async function detachSubscription(viewer: Admin, input: { siteId: string; subscriptionId: string }): Promise<void> {
  assertSuperAdmin(viewer);
  const gone = await platformDb()
    .delete(schema.siteSubscriptions)
    .where(and(eq(schema.siteSubscriptions.ownerSiteId, input.siteId), eq(schema.siteSubscriptions.stripeSubscriptionId, input.subscriptionId)))
    .returning();
  if (gone.length === 0) return;
  await recordAudit({ siteId: input.siteId, actorUserId: viewer.userId, action: "payment.detached", targetType: "site", targetId: input.siteId, metadata: { subscriptionId: input.subscriptionId } });
  await settleLevel(input.siteId);
}

/** "Check with Stripe": asks Stripe about everything the site is tied to, now. */
export async function checkWithStripe(viewer: Admin, siteId: string): Promise<void> {
  assertSuperAdmin(viewer);
  if (!paymentsReady()) throw new BillingAdminError("Stripe is not connected yet.");
  await resyncSite(siteId);
}
