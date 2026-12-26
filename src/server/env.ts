import "server-only";
import { z } from "zod";

/**
 * Every setting the server reads comes through here, so a missing or
 * malformed value fails loudly at start instead of deep inside a request.
 * Secrets live in Replit Secrets (or .env.local on a developer machine),
 * never in the repository.
 */
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),

  /** The platform's main domain. Starter addresses are subdomains of it. */
  PLATFORM_ROOT_DOMAIN: z.string().min(1).default("localhost"),
  /**
   * Hosts that serve sign-in and the dashboards, comma separated. The first
   * is the canonical one used when building links in emails.
   */
  APP_HOSTS: z.string().min(1).default("app.localhost:3000,localhost:3000"),
  /**
   * Optional, for before Cloudflare is set up: the slug of a site whose
   * public pages the hosting service's own address (such as
   * your-app.replit.app) shows. Read by the request proxy.
   */
  HOSTING_ADDRESS_SITE: z.string().optional(),
  /** Shared with the Cloudflare Worker so the app can trust its host header. */
  EDGE_SHARED_SECRET: z.string().optional(),

  /** 32 random bytes, base64. Encrypts integration keys at rest. */
  SECRETS_ENCRYPTION_KEY: z.string().optional(),
  /** Email addresses that become super admins when they first sign in. */
  SUPER_ADMIN_EMAILS: z.string().default(""),

  /** "clerk" in real use. "test" is refused in production. */
  AUTH_PROVIDER: z.enum(["clerk", "test"]).default("clerk"),
  AUTH_TEST_SECRET: z.string().optional(),

  /**
   * Where a chair writes to the platform's team, such as
   * support@chair-dashboard.com. Shown on the platform's Terms and Privacy
   * pages. Unset, those pages point at the general site's Contact Us page.
   */
  PLATFORM_CONTACT_EMAIL: z.string().optional(),

  /**
   * The platform's postal address, on one line, such as
   * "123 Main Street, Alpharetta, GA 30009". It ends every outreach
   * message, which the law asks of email nobody asked for. Unset, outreach
   * names no address.
   */
  PLATFORM_POSTAL_ADDRESS: z.string().optional(),

  SENDGRID_API_KEY: z.string().optional(),
  /**
   * The public key SendGrid shows beside "Signed Event Webhook" (Settings,
   * Mail Settings, Event Webhooks), for the endpoint
   * https://<first APP_HOSTS>/api/sendgrid/events. With it the email log
   * says what became of each message. Unset, it says only "Sent".
   */
  SENDGRID_WEBHOOK_PUBLIC_KEY: z.string().optional(),
  /**
   * The domain the platform's own email is sent from, such as
   * chair-dashboard.com: invitation@ and noreply@ that domain.
   * It must be authenticated in the platform's SendGrid account first.
   * Unset, the platform's root domain. The three settings below name one
   * address outright and come first.
   */
  PLATFORM_EMAIL_DOMAIN: z.string().optional(),
  EMAIL_CHAIR_INVITE_FROM: z.string().optional(),
  EMAIL_INVITE_FROM: z.string().optional(),
  EMAIL_NOREPLY_FROM: z.string().optional(),

  /**
   * Chairs' own domains, through Cloudflare for SaaS on the platform's zone.
   * The token needs "SSL and Certificates: Edit" on that zone and nothing
   * else. The CNAME target is the name chairs point their domain at.
   */
  CLOUDFLARE_API_TOKEN: z.string().optional(),
  CLOUDFLARE_ZONE_ID: z.string().optional(),
  CLOUDFLARE_CNAME_TARGET: z.string().optional(),

  /**
   * The platform's own Slack app, for "Connect Slack" (OAuth with the
   * incoming-webhook scope). Unset means chairs paste a webhook address
   * instead. The app's Redirect URL is https://<first APP_HOSTS>/integrations/slack/callback.
   */
  SLACK_CLIENT_ID: z.string().optional(),
  SLACK_CLIENT_SECRET: z.string().optional(),

  /**
   * Stripe, for chairs who pay for a plan or an add-on. The secret key
   * starts "sk_"; the webhook signing secret starts "whsec_" and comes
   * from the endpoint https://<first APP_HOSTS>/api/stripe/webhook. Unset
   * means nothing can be bought: levels are set by hand, as before.
   */
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),

  /**
   * "fake" swaps SendGrid and Cloudflare for stand-ins that never leave the
   * machine, for automated tests. Refused in production.
   */
  SERVICES_MODE: z.enum(["live", "fake"]).default("live"),

  /**
   * The models AI landing pages are drafted with, on the chair's own key.
   * Unset means the current default in src/server/services/ai-writers.ts.
   */
  AI_ANTHROPIC_MODEL: z.string().optional(),
  AI_OPENAI_MODEL: z.string().optional(),

  /** S3-compatible storage: AWS S3 or Cloudflare R2. Unset means local disk. */
  STORAGE_BUCKET: z.string().optional(),
  STORAGE_REGION: z.string().default("auto"),
  STORAGE_ENDPOINT: z.string().optional(),
  STORAGE_ACCESS_KEY_ID: z.string().optional(),
  STORAGE_SECRET_ACCESS_KEY: z.string().optional(),
  STORAGE_LOCAL_DIR: z.string().default(".data/files"),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Server settings are missing or wrong: ${problems}`);
  }
  const value = parsed.data;
  if (value.NODE_ENV === "production" && value.AUTH_PROVIDER === "test") {
    throw new Error("AUTH_PROVIDER=test is not allowed in production.");
  }
  if (value.NODE_ENV === "production" && value.SERVICES_MODE === "fake") {
    throw new Error("SERVICES_MODE=fake is not allowed in production.");
  }
  cached = value;
  return value;
}

/** For tests that change process.env between cases. */
export function resetEnvCache() {
  cached = undefined;
}

export function appHosts(): string[] {
  return env()
    .APP_HOSTS.split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

export function superAdminEmails(): string[] {
  return env()
    .SUPER_ADMIN_EMAILS.split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * The addresses the platform's own email comes from: invitation@ for every
 * invitation, noreply@ for notices. The super admin's invitations to
 * chairs have a setting of their own (`EMAIL_CHAIR_INVITE_FROM`), so
 * outreach can be given an address apart from the rest; unset, they share
 * invitation@. A reply never goes to any of these: every message names
 * where to answer (`sendEmail`, `resolveSiteSender`).
 */
export function platformSenders() {
  const settings = env();
  const domain = settings.PLATFORM_EMAIL_DOMAIN?.trim().toLowerCase() || settings.PLATFORM_ROOT_DOMAIN;
  // An empty setting is no setting: a secret left blank must not become an empty sender.
  return {
    chairInvite: settings.EMAIL_CHAIR_INVITE_FROM?.trim() || `invitation@${domain}`,
    invite: settings.EMAIL_INVITE_FROM?.trim() || `invitation@${domain}`,
    noreply: settings.EMAIL_NOREPLY_FROM?.trim() || `noreply@${domain}`,
  };
}

/** The platform's postal address, on one line, or null while none is set. */
export function platformPostalAddress(): string | null {
  return env().PLATFORM_POSTAL_ADDRESS?.replace(/\s+/g, " ").trim() || null;
}

/** Where a chair writes to the platform's team, or null while no address is set. */
export function platformContactEmail(): string | null {
  const email = env().PLATFORM_CONTACT_EMAIL?.trim() ?? "";
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : null;
}
