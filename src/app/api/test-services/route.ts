import { NextResponse } from "next/server";
import { z } from "zod";
import { env } from "@/server/env";
import { fakeAddDns, fakeAddPrice, fakeSetFeed, fakeWorld, resetFakeWorld } from "@/server/services/fake-world";
import { fakePay } from "@/server/services/payments";

export const dynamic = "force-dynamic";

/**
 * Lets an automated test play the outside world: add a record "at the
 * chair's domain host", publish a pretend RSS feed, say what the stand-in
 * AI services answer next, have Slack refuse posts, make a price in the
 * stand-in Stripe, pay on its page, change a subscription there, or look
 * at what the stand-in services were asked to do. Exists only when SERVICES_MODE=fake, which production refuses.
 */
function available(): boolean {
  const settings = env();
  return settings.SERVICES_MODE === "fake" && settings.NODE_ENV !== "production";
}

const command = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("add-dns"),
    type: z.enum(["CNAME", "TXT", "A"]),
    name: z.string().min(1).max(255),
    content: z.string().min(1).max(500),
  }),
  z.object({
    action: z.literal("set-feed"),
    url: z.string().min(1).max(500),
    body: z.string().max(500_000),
  }),
  z.object({
    action: z.literal("ai-answers"),
    answers: z.array(z.union([z.enum(["fail", "timeout", "refuse", "invalid"]), z.object({ output: z.unknown() })])).max(10),
  }),
  z.object({ action: z.literal("slack-refuse"), code: z.string().regex(/^[a-z_]{1,40}$/).nullable() }),
  z.object({ action: z.literal("stripe-price"), id: z.string().regex(/^price_[A-Za-z0-9]{1,40}$/), amount: z.number().int().min(0).max(10_000_000), every: z.enum(["month", "year"]).nullable().default("month") }),
  z.object({ action: z.literal("stripe-pay"), session: z.string().min(1).max(200) }),
  z.object({
    action: z.literal("stripe-subscription"),
    id: z.string().regex(/^sub_[\w-]{1,60}$/),
    customerId: z.string().regex(/^cus_[\w-]{1,60}$/).optional(),
    status: z.string().max(40).optional(),
    priceIds: z.array(z.string().max(80)).max(10).optional(),
    cancelAtPeriodEnd: z.boolean().optional(),
  }),
  z.object({ action: z.literal("reset") }),
]);

export async function GET() {
  if (!available()) return new NextResponse("Not found", { status: 404 });
  const world = fakeWorld();
  return NextResponse.json({ dns: world.dns, sent: world.sent, calls: world.calls, aiAsked: world.aiAsked, slackPosts: world.slackPosts, stripe: world.stripe });
}

export async function POST(request: Request) {
  if (!available()) return new NextResponse("Not found", { status: 404 });
  const parsed = command.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Unknown command" }, { status: 400 });
  if (parsed.data.action === "stripe-pay") return NextResponse.json({ ok: true, subscription: fakePay(parsed.data.session) });
  if (parsed.data.action === "stripe-price") fakeAddPrice(parsed.data.id, parsed.data.amount, parsed.data.every);
  else if (parsed.data.action === "stripe-subscription") {
    // Makes a subscription as if it were paid for outside this platform, or changes one Stripe already has.
    const { stripe } = fakeWorld();
    const { id, customerId, status, priceIds, cancelAtPeriodEnd } = parsed.data;
    const had = stripe.subscriptions[id];
    const customer = customerId ?? had?.customerId ?? "cus_test_outside";
    if (!stripe.customers.includes(customer)) stripe.customers.push(customer);
    stripe.subscriptions[id] = {
      id,
      customerId: customer,
      status: status ?? had?.status ?? "active",
      priceIds: priceIds ?? had?.priceIds ?? [],
      periodEnd: had?.periodEnd ?? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      cancelAtPeriodEnd: cancelAtPeriodEnd ?? had?.cancelAtPeriodEnd ?? false,
    };
  } else if (parsed.data.action === "reset") resetFakeWorld();
  else if (parsed.data.action === "set-feed") fakeSetFeed(parsed.data.url, parsed.data.body);
  else if (parsed.data.action === "slack-refuse") fakeWorld().slackRefuse = parsed.data.code;
  else if (parsed.data.action === "ai-answers") fakeWorld().aiQueue.push(...parsed.data.answers);
  else fakeAddDns(parsed.data);
  return NextResponse.json({ ok: true });
}
