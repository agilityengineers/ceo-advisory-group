import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/server/env";
import { logWarning } from "@/server/log";
import { fakeId, fakeWorld } from "./fake-world";

/**
 * Stripe, behind an interface with a stand-in.
 *
 * Checked against Stripe's documentation (API version 2026-12-16.endive):
 *  - requests are form-encoded, signed in with the secret key as the basic
 *    auth user name, and pinned to one API version with Stripe-Version;
 *  - a Checkout Session in subscription mode gives back `url`, where the
 *    customer pays; `client_reference_id` carries our own reference;
 *  - when the time already paid for ends is on each subscription item
 *    (`items.data[].current_period_end`), no longer on the subscription;
 *  - a webhook is signed in its Stripe-Signature header: `t=` a timestamp
 *    and one or more `v1=` HMAC-SHA256 of "<t>.<raw body>" under the
 *    endpoint's signing secret. Events can arrive in any order and more
 *    than once, so a handler asks Stripe for the subscription as it is now.
 *
 * Nothing here ever holds a card number: paying happens on Stripe's own page.
 */

export const STRIPE_API_VERSION = "2026-12-16.endive";

export class PaymentsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PaymentsError";
  }
}

export type StripePrice = {
  id: string;
  active: boolean;
  /** In the currency's smallest unit. Null for a price with tiers or a custom amount. */
  amount: number | null;
  currency: string;
  /** Null for a one-time price. */
  every: "day" | "week" | "month" | "year" | null;
  everyCount: number;
};

export type StripeSubscription = {
  id: string;
  customerId: string;
  status: string;
  priceIds: string[];
  periodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
};

export type StripeCheckout = {
  id: string;
  /** Our own reference, sent when the checkout was made: the chair site's id. */
  reference: string | null;
  subscriptionId: string | null;
  customerId: string | null;
  complete: boolean;
};

export interface Payments {
  /** A price as Stripe has it. Throws PaymentsError in plain words when there is none. */
  price(priceId: string): Promise<StripePrice>;
  /** Makes a page on Stripe where the customer pays for these prices each month or year. */
  startCheckout(input: { priceIds: string[]; reference: string; email: string; customerId?: string | null; successUrl: string; cancelUrl: string }): Promise<{ id: string; url: string }>;
  checkout(sessionId: string): Promise<StripeCheckout | null>;
  subscription(subscriptionId: string): Promise<StripeSubscription | null>;
  /** Every subscription a customer has, ended ones included. */
  subscriptionsOf(customerId: string): Promise<StripeSubscription[]>;
  /** Stripe's own page where a customer changes their card or cancels. */
  portal(customerId: string, returnUrl: string): Promise<string>;
}

/** True when the platform has its Stripe keys, so something can be bought. */
export function paymentsReady(): boolean {
  const settings = env();
  return settings.SERVICES_MODE === "fake" || Boolean(settings.STRIPE_SECRET_KEY && settings.STRIPE_WEBHOOK_SECRET);
}

export function payments(): Payments {
  const settings = env();
  if (settings.SERVICES_MODE === "fake") return new FakePayments();
  if (!settings.STRIPE_SECRET_KEY) throw new PaymentsError("Payments are not set up yet.");
  return new LivePayments(settings.STRIPE_SECRET_KEY);
}

/* ---------- the webhook's signature ---------- */

/** How old a signed event may be: Stripe's own libraries use five minutes. */
const TOLERANCE_SECONDS = 300;

/**
 * True when the body was signed by Stripe with this endpoint's secret, not
 * long ago. `body` must be the request exactly as it arrived.
 */
export function signedByStripe(body: string, header: string | null, secret: string, now: Date = new Date()): boolean {
  if (!header || !secret) return false;
  let timestamp = "";
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const at = part.indexOf("=");
    if (at < 0) continue;
    const key = part.slice(0, at).trim();
    const value = part.slice(at + 1).trim();
    if (key === "t") timestamp = value;
    // Only v1 counts. Anything else is ignored, as Stripe asks.
    else if (key === "v1") signatures.push(value);
  }
  if (!/^\d+$/.test(timestamp) || signatures.length === 0) return false;
  if (Math.abs(now.getTime() / 1000 - Number(timestamp)) > TOLERANCE_SECONDS) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(`${timestamp}.${body}`, "utf8").digest("hex"), "utf8");
  return signatures.some((signature) => {
    const given = Buffer.from(signature, "utf8");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

/** The header Stripe would send for this body, for tests and the stand-in. */
export function stripeSignature(body: string, secret: string, now: Date = new Date()): string {
  const timestamp = Math.floor(now.getTime() / 1000);
  return `t=${timestamp},v1=${createHmac("sha256", secret).update(`${timestamp}.${body}`, "utf8").digest("hex")}`;
}

/* ---------- the real service ---------- */

type Json = Record<string, unknown>;
const text = (value: unknown): string | null => (typeof value === "string" && value ? value : null);
/** A field that is an id, or an object with one, depending on what was asked to be filled in. */
const idOf = (value: unknown): string | null => text(value) ?? (value && typeof value === "object" ? text((value as Json).id) : null);

function readSubscription(raw: Json): StripeSubscription {
  const items = ((raw.items as Json | undefined)?.data as Json[] | undefined) ?? [];
  // The end of the time paid for is on each item now. An older account's events may still carry it on the subscription.
  const ends = [...items.map((item) => item.current_period_end), raw.current_period_end].filter((value): value is number => typeof value === "number");
  return {
    id: String(raw.id),
    customerId: idOf(raw.customer) ?? "",
    status: String(raw.status ?? ""),
    priceIds: items.flatMap((item) => idOf(item.price) ?? []),
    periodEnd: ends.length > 0 ? new Date(Math.max(...ends) * 1000) : null,
    cancelAtPeriodEnd: raw.cancel_at_period_end === true,
  };
}

class LivePayments implements Payments {
  constructor(private readonly key: string) {}

  private async call(method: "GET" | "POST", path: string, params: [string, string][] = []): Promise<{ status: number; body: Json }> {
    const query = new URLSearchParams(params).toString();
    let response: Response;
    try {
      response = await fetch(`https://api.stripe.com/v1${path}${method === "GET" && query ? `?${query}` : ""}`, {
        method,
        headers: {
          Authorization: `Basic ${Buffer.from(`${this.key}:`).toString("base64")}`,
          "Stripe-Version": STRIPE_API_VERSION,
          ...(method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
        },
        body: method === "POST" ? query : undefined,
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new PaymentsError("Stripe could not be reached. Try again in a few minutes.");
    }
    const body = (await response.json().catch(() => ({}))) as Json;
    if (response.status === 401) throw new PaymentsError("Stripe refused the platform's key. Check STRIPE_SECRET_KEY.");
    if (response.status >= 500 || response.status === 429) throw new PaymentsError("Stripe is busy. Try again in a few minutes.");
    if (response.status >= 400) {
      // Stripe's own reason, for whoever reads the log. Its type, code and field only: never the request, which holds an email address.
      const reason = (body.error ?? {}) as Json;
      logWarning(`Stripe refused ${method} ${path.split("/").slice(0, 2).join("/")}`, `status ${response.status}, ${text(reason.type) ?? "no type"}, ${text(reason.code) ?? "no code"}, field ${text(reason.param) ?? "none"}`);
    }
    return { status: response.status, body };
  }

  async price(priceId: string): Promise<StripePrice> {
    const { status, body } = await this.call("GET", `/prices/${encodeURIComponent(priceId)}`);
    if (status !== 200) throw new PaymentsError("Stripe has no price with that id. Copy it from the price's page in Stripe: it starts with price_.");
    const recurring = body.recurring as Json | null | undefined;
    const every = text(recurring?.interval);
    return {
      id: String(body.id),
      active: body.active === true,
      amount: typeof body.unit_amount === "number" ? body.unit_amount : null,
      currency: String(body.currency ?? ""),
      every: every === "day" || every === "week" || every === "month" || every === "year" ? every : null,
      everyCount: typeof recurring?.interval_count === "number" ? recurring.interval_count : 1,
    };
  }

  async startCheckout(input: { priceIds: string[]; reference: string; email: string; customerId?: string | null; successUrl: string; cancelUrl: string }) {
    const params: [string, string][] = [
      ["mode", "subscription"],
      ["success_url", input.successUrl],
      ["cancel_url", input.cancelUrl],
      ["client_reference_id", input.reference],
      ["metadata[site_id]", input.reference],
      ...input.priceIds.flatMap((priceId, index): [string, string][] => [
        [`line_items[${index}][price]`, priceId],
        [`line_items[${index}][quantity]`, "1"],
      ]),
      // Somebody who has paid before keeps one customer record; otherwise Stripe makes one for this email.
      input.customerId ? ["customer", input.customerId] : ["customer_email", input.email],
    ];
    const { status, body } = await this.call("POST", "/checkout/sessions", params);
    const url = text(body.url);
    if (status !== 200 || !url) throw new PaymentsError("Stripe could not start the checkout. Nothing was charged. Try again in a few minutes.");
    return { id: String(body.id), url };
  }

  async checkout(sessionId: string): Promise<StripeCheckout | null> {
    const { status, body } = await this.call("GET", `/checkout/sessions/${encodeURIComponent(sessionId)}`);
    if (status !== 200) return null;
    return { id: String(body.id), reference: text(body.client_reference_id), subscriptionId: idOf(body.subscription), customerId: idOf(body.customer), complete: body.status === "complete" };
  }

  async subscription(subscriptionId: string): Promise<StripeSubscription | null> {
    const { status, body } = await this.call("GET", `/subscriptions/${encodeURIComponent(subscriptionId)}`);
    return status === 200 ? readSubscription(body) : null;
  }

  async subscriptionsOf(customerId: string): Promise<StripeSubscription[]> {
    const { status, body } = await this.call("GET", "/subscriptions", [
      ["customer", customerId],
      ["status", "all"],
      ["limit", "100"],
    ]);
    if (status !== 200) throw new PaymentsError("Stripe has no customer with that id. Copy it from the customer's page in Stripe: it starts with cus_.");
    return ((body.data as Json[] | undefined) ?? []).map(readSubscription);
  }

  async portal(customerId: string, returnUrl: string): Promise<string> {
    const { status, body } = await this.call("POST", "/billing_portal/sessions", [
      ["customer", customerId],
      ["return_url", returnUrl],
    ]);
    const url = text(body.url);
    if (status !== 200 || !url) throw new PaymentsError("Stripe could not open your billing page. Try again in a few minutes.");
    return url;
  }
}

/* ---------- the stand-in ---------- */

class FakePayments implements Payments {
  async price(priceId: string): Promise<StripePrice> {
    fakeWorld().calls.push(`stripe.price:${priceId}`);
    const price = fakeWorld().stripe.prices[priceId];
    if (!price) throw new PaymentsError("Stripe has no price with that id. Copy it from the price's page in Stripe: it starts with price_.");
    return price;
  }

  async startCheckout(input: { priceIds: string[]; reference: string; email: string; customerId?: string | null; successUrl: string; cancelUrl: string }) {
    const world = fakeWorld();
    const id = fakeId("cs_test");
    world.calls.push(`stripe.checkout:${input.priceIds.join("+")}`);
    world.stripe.checkouts[id] = { id, priceIds: input.priceIds, reference: input.reference, email: input.email, customerId: input.customerId ?? null, subscriptionId: null, successUrl: input.successUrl };
    // The stand-in has no page of its own: the test pays with `fakePay`, then follows the way back.
    return { id, url: input.successUrl.replace("{CHECKOUT_SESSION_ID}", id) };
  }

  async checkout(sessionId: string): Promise<StripeCheckout | null> {
    const made = fakeWorld().stripe.checkouts[sessionId];
    if (!made) return null;
    return { id: made.id, reference: made.reference, subscriptionId: made.subscriptionId, customerId: made.customerId, complete: made.subscriptionId !== null };
  }

  async subscription(subscriptionId: string): Promise<StripeSubscription | null> {
    fakeWorld().calls.push(`stripe.subscription:${subscriptionId}`);
    return fakeWorld().stripe.subscriptions[subscriptionId] ?? null;
  }

  async subscriptionsOf(customerId: string): Promise<StripeSubscription[]> {
    const all = Object.values(fakeWorld().stripe.subscriptions).filter((subscription) => subscription.customerId === customerId);
    if (all.length === 0 && !fakeWorld().stripe.customers.includes(customerId)) {
      throw new PaymentsError("Stripe has no customer with that id. Copy it from the customer's page in Stripe: it starts with cus_.");
    }
    return all;
  }

  async portal(customerId: string, returnUrl: string): Promise<string> {
    fakeWorld().calls.push(`stripe.portal:${customerId}`);
    return `${returnUrl}${returnUrl.includes("?") ? "&" : "?"}billing=opened`;
  }
}

/** Plays the customer paying on Stripe's page: the subscription now exists, as Stripe would have it. */
export function fakePay(sessionId: string, now: Date = new Date()): StripeSubscription {
  const world = fakeWorld();
  const made = world.stripe.checkouts[sessionId];
  if (!made) throw new Error(`no fake checkout ${sessionId}`);
  const customerId = made.customerId ?? fakeId("cus_test");
  if (!world.stripe.customers.includes(customerId)) world.stripe.customers.push(customerId);
  const subscription: StripeSubscription = { id: fakeId("sub_test"), customerId, status: "active", priceIds: made.priceIds, periodEnd: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000), cancelAtPeriodEnd: false };
  world.stripe.subscriptions[subscription.id] = subscription;
  made.subscriptionId = subscription.id;
  made.customerId = customerId;
  return subscription;
}
