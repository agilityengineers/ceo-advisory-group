import { sql } from "drizzle-orm";
import { boolean, check, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { addOns } from "./outreach";
import { sites, users } from "./platform";

/**
 * Billing: what a chair can pay for, and what each chair site pays for.
 *
 * The prices themselves live in Stripe. A plan or an add-on carries the
 * id of its Stripe price, and what Stripe said that price is (an amount, a
 * currency and how often), checked when it is saved. A Stripe price never
 * changes, so that copy stays true; a new price is a new id.
 *
 * These are the platform's own tables: no site's, event's or advisor's
 * door may read or write them (0056_step38_payments.sql). A chair's
 * screens read through src/server/billing.ts.
 */

/** How often a price is charged, as Stripe says it. */
export type PriceEvery = "day" | "week" | "month" | "year";

/** A package a chair can enrol in, such as Growth Track. */
export const plans = pgTable(
  "plans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    /** A sentence or two under the name, on the chair's screen. */
    note: text("note").notNull().default(""),
    stripePriceId: text("stripe_price_id").notNull(),
    /** In the currency's smallest unit: cents. */
    amount: integer("amount").notNull(),
    currency: text("currency").notNull(),
    every: text("every").$type<PriceEvery>().notNull(),
    everyCount: integer("every_count").notNull().default(1),
    /** Enrolling makes the chair's account a full one. */
    givesFullAccount: boolean("gives_full_account").notNull().default(true),
    /** Offered to chairs. A plan taken off offer keeps the chairs it has. */
    offered: boolean("offered").notNull().default(true),
    sort: integer("sort").notNull().default(0),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("plans_stripe_price_key").on(t.stripePriceId), check("plans_every_valid", sql`${t.every} in ('day','week','month','year')`)],
);

/** The add-ons a plan includes, at no further cost. */
export const planAddOns = pgTable(
  "plan_add_ons",
  {
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    addOnId: uuid("add_on_id")
      .notNull()
      .references(() => addOns.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.planId, t.addOnId] })],
);

/** What an add-on costs by itself. An add-on with no row here is listed only, as before. */
export const addOnPrices = pgTable(
  "add_on_prices",
  {
    addOnId: uuid("add_on_id")
      .primaryKey()
      .references(() => addOns.id, { onDelete: "cascade" }),
    stripePriceId: text("stripe_price_id").notNull(),
    amount: integer("amount").notNull(),
    currency: text("currency").notNull(),
    every: text("every").$type<PriceEvery>().notNull(),
    everyCount: integer("every_count").notNull().default(1),
  },
  (t) => [uniqueIndex("add_on_prices_stripe_price_key").on(t.stripePriceId), check("add_on_prices_every_valid", sql`${t.every} in ('day','week','month','year')`)],
);

/**
 * A Stripe subscription that belongs to a chair site, as Stripe last
 * described it. A site may have more than one: a plan, and an add-on
 * bought later. `priceIds` is what the subscription is for; which plan
 * and which add-ons that means is worked out as it is read.
 */
export const siteSubscriptions = pgTable(
  "site_subscriptions",
  {
    stripeSubscriptionId: text("stripe_subscription_id").primaryKey(),
    /** Named owner_site_id, not site_id: the row is the platform's record of a payment, not the site's own data. */
    ownerSiteId: uuid("owner_site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    stripeCustomerId: text("stripe_customer_id").notNull(),
    /** Stripe's own word: active, trialing, past_due, unpaid, canceled, incomplete, incomplete_expired, paused. */
    status: text("status").notNull(),
    priceIds: jsonb("price_ids").$type<string[]>().notNull().default([]),
    /** When the time already paid for ends. */
    periodEnd: timestamp("period_end", { withTimezone: true }),
    /** The chair has cancelled: it ends at `periodEnd`. */
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    /** The super admin attached it by hand, for a chair who did not go through checkout here. */
    attachedByUserId: uuid("attached_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("site_subscriptions_site_idx").on(t.ownerSiteId)],
);

/**
 * The super admin's own word on one add-on for one chair site: included
 * whatever they pay for, or held back whatever their plan includes. With
 * no row, the chair has what their plan and their purchases give them.
 */
export const siteAddOnChoices = pgTable(
  "site_add_on_choices",
  {
    ownerSiteId: uuid("owner_site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    addOnId: uuid("add_on_id")
      .notNull()
      .references(() => addOns.id, { onDelete: "cascade" }),
    included: boolean("included").notNull(),
    setByUserId: uuid("set_by_user_id").references(() => users.id, { onDelete: "set null" }),
    setAt: timestamp("set_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.ownerSiteId, t.addOnId] })],
);

/** Each event Stripe sent that was acted on, so one sent twice is acted on once. */
export const paymentEvents = pgTable("payment_events", {
  id: text("id").primaryKey(),
  type: text("type").notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
});
