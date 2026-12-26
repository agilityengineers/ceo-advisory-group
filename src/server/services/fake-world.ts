import "server-only";

/**
 * A stand-in for the outside world, used by automated tests and whenever
 * SERVICES_MODE=fake. Nothing here leaves the machine.
 *
 * It holds one pretend public DNS. The fake Cloudflare for SaaS, the fake
 * SendGrid and the fake chair-side Cloudflare all read and write it, so a
 * test can add a record "at the chair's domain host" and watch a status
 * move from Waiting to Connected, exactly as the real services would.
 *
 * Keys and tokens are judged by what they contain:
 *   "invalid"  the service refuses the key
 *   "nosend"   a SendGrid key that may not send mail
 *   "nodns"    a Cloudflare token that cannot read DNS records
 *   "nozone"   a Cloudflare token that cannot see any domain
 *
 * It also holds pretend RSS feeds, and answers video look-ups by the
 * video's id: an id containing "nopreview" has no picture, and one
 * containing "unknown" is a video the site knows nothing about.
 *
 * The AI services (landing pages) refuse a key containing "invalid".
 * What they write is taken from `aiQueue`, one entry per request: "fail",
 * "timeout", "refuse", "invalid" (an answer of the wrong shape), or
 * `{ output }` to answer with exactly that. With the queue empty they
 * answer with the stand-in draft the request carries. What they were
 * asked is kept in `aiAsked` (never a key), so a test can read what the
 * AI was told.
 *
 * Slack keeps what it was sent in `slackPosts`, with the last four
 * characters of the webhook address and never the address itself. While
 * `slackRefuse` holds one of Slack's error codes ("channel_is_archived",
 * "no_service", "timeout"...), every post is refused with it. A webhook
 * address containing "invalid" is one Slack no longer knows. "Connect
 * Slack" comes straight back as if the chair had chosen #new-guests; an
 * OAuth code containing "denied" is one Slack refuses.
 */

export type FakeDnsRecord = { id: string; type: string; name: string; content: string };

export type FakeSentEmail = {
  /** Whose SendGrid account sent it. */
  via: "platform" | "chair";
  keyLast4: string | null;
  from: string;
  fromName: string | null;
  replyTo: string | null;
  to: string;
  subject: string;
  /** The plain text, so a test can follow the links in it. */
  text?: string;
  /** The HTML part, when the message had one. */
  html?: string;
  headers?: Record<string, string>;
  /** SendGrid's tracking settings as they were sent. */
  tracking?: { clickTracking: { enable: boolean; enableText: boolean }; openTracking: { enable: boolean } };
};

export type FakeSlackPost = { webhookLast4: string; text: string; blocks: unknown[] };

export type FakeAiAnswer = "fail" | "timeout" | "refuse" | "invalid" | { output: unknown };

export type FakeWorld = {
  dns: FakeDnsRecord[];
  customHostnames: { id: string; hostname: string }[];
  sendgridDomains: { id: string; domain: string }[];
  sent: FakeSentEmail[];
  /** Addresses the stand-in SendGrid refuses, with the reason it gives, as the real one answers a 400 or 403. */
  refuseMail: Record<string, string>;
  /** Pretend RSS feeds: what each address answers with. Any other address is "not found". */
  feeds: Record<string, string>;
  /** What the stand-in AI services answer with next, one entry per request. */
  aiQueue: FakeAiAnswer[];
  /** What the stand-in AI services were asked, in order: which answer shape, and the two messages. */
  aiAsked: { provider: string; schemaName: string; system: string; prompt: string }[];
  /** What the stand-in Slack was sent. */
  slackPosts: FakeSlackPost[];
  /** Slack's error code for every post, while set. */
  slackRefuse: string | null;
  /** The stand-in Stripe: the prices it knows, the checkouts it made, and the subscriptions customers hold. */
  stripe: {
    prices: Record<string, { id: string; active: boolean; amount: number | null; currency: string; every: "day" | "week" | "month" | "year" | null; everyCount: number }>;
    checkouts: Record<string, { id: string; priceIds: string[]; reference: string; email: string; customerId: string | null; subscriptionId: string | null; successUrl: string }>;
    subscriptions: Record<string, { id: string; customerId: string; status: string; priceIds: string[]; periodEnd: Date | null; cancelAtPeriodEnd: boolean }>;
    customers: string[];
  };
  /** Every call a fake service received, for tests that assert "was not called". */
  calls: string[];
  nextId: number;
};

const holder = globalThis as unknown as { cagFakeWorld?: FakeWorld };

function empty(): FakeWorld {
  return { dns: [], customHostnames: [], sendgridDomains: [], sent: [], refuseMail: {}, feeds: {}, aiQueue: [], aiAsked: [], slackPosts: [], slackRefuse: null, stripe: { prices: {}, checkouts: {}, subscriptions: {}, customers: [] }, calls: [], nextId: 1 };
}

export function fakeWorld(): FakeWorld {
  holder.cagFakeWorld ??= empty();
  return holder.cagFakeWorld;
}

export function resetFakeWorld() {
  holder.cagFakeWorld = empty();
}

export function fakeId(prefix: string): string {
  const world = fakeWorld();
  const id = `${prefix}-${world.nextId}`;
  world.nextId += 1;
  return id;
}

/** Adds a record to the pretend public DNS, as a chair would at their domain host. */
export function fakeAddDns(record: { type: string; name: string; content: string }): FakeDnsRecord {
  const world = fakeWorld();
  const name = record.name.toLowerCase().replace(/\.$/, "");
  const type = record.type.toUpperCase();
  const content = record.content.replace(/\.$/, "");
  const existing = world.dns.find((r) => r.type === type && r.name === name && r.content === content);
  if (existing) return existing;
  const created = { id: fakeId("dns"), type, name, content };
  world.dns.push(created);
  return created;
}

export function fakeHasDns(record: { type: string; name: string; content: string }): boolean {
  const name = record.name.toLowerCase().replace(/\.$/, "");
  const content = record.content.replace(/\.$/, "").toLowerCase();
  return fakeWorld().dns.some(
    (r) => r.type === record.type.toUpperCase() && r.name === name && r.content.toLowerCase() === content,
  );
}

/** Publishes a pretend RSS feed at an address, or takes it down again with an empty body. */
export function fakeSetFeed(url: string, body: string) {
  const world = fakeWorld();
  if (body) world.feeds[url] = body;
  else delete world.feeds[url];
}

/** Gives the stand-in Stripe a price, as the owner would make one in Stripe's dashboard. */
export function fakeAddPrice(id: string, amount: number, every: "month" | "year" | null = "month", active = true) {
  fakeWorld().stripe.prices[id] = { id, active, amount, currency: "usd", every, everyCount: 1 };
}
