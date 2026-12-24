import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The real Stripe client, with the network replaced: what it sends must be
 * what Stripe's documentation asks for, and what it reads must be where
 * Stripe now puts it. No test here, or anywhere, calls Stripe itself.
 */

const { resetEnvCache } = await import("@/server/env");
const { payments, paymentsReady, PaymentsError, STRIPE_API_VERSION } = await import("@/server/services/payments");

type Sent = { url: string; method: string; headers: Record<string, string>; body: URLSearchParams | null };
let sent: Sent[] = [];
let answers: { status: number; body: unknown }[] = [];
const before = { mode: process.env.SERVICES_MODE, key: process.env.STRIPE_SECRET_KEY };

beforeEach(() => {
  sent = [];
  answers = [];
  process.env.SERVICES_MODE = "live";
  process.env.STRIPE_SECRET_KEY = "sk_test_forThisTestOnly";
  resetEnvCache();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    sent.push({ url, method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: typeof init.body === "string" ? new URLSearchParams(init.body) : null });
    const answer = answers.shift() ?? { status: 200, body: {} };
    return new Response(JSON.stringify(answer.body), { status: answer.status });
  });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  process.env.SERVICES_MODE = before.mode;
  if (before.key === undefined) delete process.env.STRIPE_SECRET_KEY;
  else process.env.STRIPE_SECRET_KEY = before.key;
  resetEnvCache();
});

describe("the Stripe client", () => {
  it("signs in with the secret key, names its API version, and sends a form", async () => {
    answers.push({ status: 200, body: { id: "cs_1", url: "https://checkout.stripe.com/c/pay/cs_1" } });
    const made = await payments().startCheckout({ priceIds: ["price_a"], reference: "site-1", email: "chair@example.test", successUrl: "https://app.example.test/back?paid={CHECKOUT_SESSION_ID}", cancelUrl: "https://app.example.test/back" });
    expect(made).toEqual({ id: "cs_1", url: "https://checkout.stripe.com/c/pay/cs_1" });
    const [request] = sent;
    expect([request.method, request.url]).toEqual(["POST", "https://api.stripe.com/v1/checkout/sessions"]);
    expect(request.headers.Authorization).toBe(`Basic ${Buffer.from("sk_test_forThisTestOnly:").toString("base64")}`);
    expect(request.headers["Stripe-Version"]).toBe(STRIPE_API_VERSION);
    expect(request.headers["Content-Type"]).toBe("application/x-www-form-urlencoded");
    expect(Object.fromEntries(request.body!)).toEqual({
      mode: "subscription",
      success_url: "https://app.example.test/back?paid={CHECKOUT_SESSION_ID}",
      cancel_url: "https://app.example.test/back",
      client_reference_id: "site-1",
      "metadata[site_id]": "site-1",
      "line_items[0][price]": "price_a",
      "line_items[0][quantity]": "1",
      customer_email: "chair@example.test",
    });
  });

  it("keeps one customer for somebody who has paid before", async () => {
    answers.push({ status: 200, body: { id: "cs_2", url: "https://checkout.stripe.com/c/pay/cs_2" } });
    await payments().startCheckout({ priceIds: ["price_a"], reference: "site-1", email: "chair@example.test", customerId: "cus_9", successUrl: "https://a.test/s", cancelUrl: "https://a.test/c" });
    expect(sent[0].body!.get("customer")).toBe("cus_9");
    expect(sent[0].body!.has("customer_email")).toBe(false);
  });

  it("reads a price, and says in plain words when Stripe has none", async () => {
    answers.push({ status: 200, body: { id: "price_a", active: true, unit_amount: 79500, currency: "usd", recurring: { interval: "month", interval_count: 1 } } });
    expect(await payments().price("price_a")).toEqual({ id: "price_a", active: true, amount: 79500, currency: "usd", every: "month", everyCount: 1 });
    expect([sent[0].method, sent[0].url]).toEqual(["GET", "https://api.stripe.com/v1/prices/price_a"]);
    // A one-time price has nothing under `recurring`.
    answers.push({ status: 200, body: { id: "price_b", active: true, unit_amount: 5000, currency: "usd", recurring: null } });
    expect(await payments().price("price_b")).toMatchObject({ every: null, everyCount: 1 });
    answers.push({ status: 404, body: { error: { type: "invalid_request_error", code: "resource_missing", param: "price" } } });
    await expect(payments().price("price_nobody")).rejects.toThrow("Stripe has no price with that id.");
  });

  it("reads when the time paid for ends from the subscription's items, where Stripe now puts it", async () => {
    const subscription = { id: "sub_1", customer: "cus_1", status: "active", cancel_at_period_end: true, items: { data: [{ price: { id: "price_a" }, current_period_end: 1800000000 }, { price: "price_b", current_period_end: 1800003600 }] } };
    answers.push({ status: 200, body: subscription });
    expect(await payments().subscription("sub_1")).toEqual({ id: "sub_1", customerId: "cus_1", status: "active", priceIds: ["price_a", "price_b"], periodEnd: new Date(1800003600 * 1000), cancelAtPeriodEnd: true });
    // A customer filled in as an object, and no items yet.
    answers.push({ status: 200, body: { id: "sub_2", customer: { id: "cus_2" }, status: "incomplete", items: { data: [] } } });
    expect(await payments().subscription("sub_2")).toEqual({ id: "sub_2", customerId: "cus_2", status: "incomplete", priceIds: [], periodEnd: null, cancelAtPeriodEnd: false });
    answers.push({ status: 404, body: { error: { code: "resource_missing" } } });
    expect(await payments().subscription("sub_nobody")).toBeNull();
    // Every subscription a customer has, ended ones included.
    answers.push({ status: 200, body: { data: [subscription] } });
    expect(await payments().subscriptionsOf("cus_1")).toHaveLength(1);
    expect(sent[3].url).toBe("https://api.stripe.com/v1/subscriptions?customer=cus_1&status=all&limit=100");
  });

  it("reads a checkout on the way back, and opens the billing page", async () => {
    answers.push({ status: 200, body: { id: "cs_1", status: "complete", client_reference_id: "site-1", subscription: "sub_1", customer: "cus_1" } });
    expect(await payments().checkout("cs_1")).toEqual({ id: "cs_1", reference: "site-1", subscriptionId: "sub_1", customerId: "cus_1", complete: true });
    answers.push({ status: 200, body: { id: "cs_2", status: "open", client_reference_id: "site-1", subscription: null, customer: null } });
    expect(await payments().checkout("cs_2")).toMatchObject({ complete: false, subscriptionId: null });
    answers.push({ status: 200, body: { url: "https://billing.stripe.com/p/session/x" } });
    expect(await payments().portal("cus_1", "https://a.test/back")).toBe("https://billing.stripe.com/p/session/x");
    expect([sent[2].url, Object.fromEntries(sent[2].body!)]).toEqual(["https://api.stripe.com/v1/billing_portal/sessions", { customer: "cus_1", return_url: "https://a.test/back" }]);
  });

  it("says what went wrong in plain words, and never repeats the key", async () => {
    answers.push({ status: 401, body: { error: { message: "Invalid API Key provided: sk_test_****Only" } } });
    const refused = await payments().price("price_a").catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(PaymentsError);
    expect((refused as Error).message).toBe("Stripe refused the platform's key. Check STRIPE_SECRET_KEY.");
    answers.push({ status: 503, body: {} });
    await expect(payments().price("price_a")).rejects.toThrow("Stripe is busy.");
    answers.push({ status: 400, body: { error: { type: "invalid_request_error", code: "parameter_unknown", param: "line_items", message: "something about chair@example.test" } } });
    await expect(payments().startCheckout({ priceIds: ["price_a"], reference: "s", email: "chair@example.test", successUrl: "https://a.test/s", cancelUrl: "https://a.test/c" })).rejects.toThrow("Nothing was charged.");
    // The log has Stripe's type, code and field, and nothing a person typed.
    const logged = vi.mocked(console.warn).mock.calls.flat().join(" ");
    expect(logged).toContain("invalid_request_error, parameter_unknown, field line_items");
    expect(logged).not.toMatch(/example\.test|sk_test/);
    vi.stubGlobal("fetch", async () => {
      throw new Error("network down");
    });
    await expect(payments().price("price_a")).rejects.toThrow("Stripe could not be reached.");
  });

  it("is not ready until both keys are there", () => {
    expect(paymentsReady()).toBe(true);
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    delete process.env.STRIPE_WEBHOOK_SECRET;
    resetEnvCache();
    expect(paymentsReady()).toBe(false);
    process.env.STRIPE_WEBHOOK_SECRET = secret;
    delete process.env.STRIPE_SECRET_KEY;
    resetEnvCache();
    expect(paymentsReady()).toBe(false);
    expect(() => payments()).toThrow("Payments are not set up yet.");
  });
});
