import "server-only";
import sendgrid from "@sendgrid/mail";
import { eq } from "drizzle-orm";
import { PLATFORM, platformCredit } from "@/features/platform/identity";
import { platformDb, schema } from "@/server/db/client";
import { resolveSiteSender } from "@/server/email-settings";
import { env, platformContactEmail, platformSenders } from "@/server/env";
import { appOrigin } from "@/server/invite-links";
import { isMainSite, primaryAddress } from "@/server/tenancy/sites";
import { chairSendgrid } from "./chair-services";
import { emailHtml, type EmailBrand } from "./email-layout";
import { fakeWorld } from "./fake-world";
import { logError, logInfo } from "@/server/log";

/**
 * Platform email, sent through SendGrid. Each kind of message goes out
 * from its own address:
 *
 *   chairInvite  the super admin's invitations to chairs
 *   invite       every other invitation
 *   noreply      messages that need no reply
 *
 * Every message is written as plain text and goes out with an HTML part
 * made from the same words (email-layout.ts), so all of them look alike:
 * the platform's own under the platform's name, a site's under the site's.
 *
 * With no SendGrid key set (a developer machine, the tests) nothing is
 * sent: the message is written to the email log and the console instead.
 *
 * `sendSiteEmail` is for mail a site sends in its chair's name, which may
 * go out from the chair's own domain.
 */

export type Sender = "chairInvite" | "invite" | "noreply";

export type OutgoingEmail = {
  siteId?: string | null;
  /** What the message is, such as "chair_invitation". Kept in the log. */
  kind: string;
  to: string;
  sender: Sender;
  /** Shown as the sender's name, for example the chair's name. */
  fromName?: string;
  replyTo?: string;
  subject: string;
  text: string;
  /** The HTML part, when a message brings its own. Otherwise it is made from the text. */
  html?: string;
  /**
   * The words on the button the message's main link is drawn as, such as
   * "Set your password". The link is the first line of the text that is a
   * web address and nothing else. Without it the address is a plain link.
   */
  button?: string;
  /**
   * Send the text alone, with no HTML part. For a message one person
   * writes to another, such as outreach: it should read as a note from
   * them, not as a notice from a system.
   */
  plain?: boolean;
  /**
   * Extra headers, such as List-Unsubscribe. SendGrid's v3 Mail Send takes
   * them in its top-level `headers` object; it refuses only the ones it
   * sets itself (From, To, Subject, Reply-To and the like).
   */
  headers?: Record<string, string>;
  /**
   * Count opens for this message. Off unless asked for, and only outreach
   * asks. Click tracking is always off: SendGrid would wrap every link in
   * its own redirect, and mail filters such as Mimecast then wrap that
   * again, so an invitation or sign-in link must reach the inbox exactly as
   * we wrote it.
   */
  trackOpens?: boolean;
};

/**
 * SendGrid's per-message tracking settings. These override the account's
 * own settings, so a link is never rewritten whatever the account says.
 */
export function trackingSettings(trackOpens = false) {
  return {
    clickTracking: { enable: false, enableText: false },
    openTracking: { enable: trackOpens },
  };
}

export type SendResult = { status: "sent" | "logged" | "failed"; error?: string };

export const NO_PLATFORM_KEY = "No SendGrid key is set for the platform, so nothing was sent.";

/**
 * Why SendGrid refused a message, in its own words. Its library's error
 * says only "Bad Request" or "Forbidden"; the reason is in the answer's
 * body, such as "The from address does not match a verified Sender
 * Identity". Never the key: SendGrid does not send it back.
 */
export function sendgridReason(error: unknown): string {
  const failure = error as { code?: number; message?: string; response?: { body?: { errors?: { message?: string; field?: string | null }[] } } } | null;
  const details = (failure?.response?.body?.errors ?? [])
    .map((e) => [e.message, e.field ? `(${e.field})` : ""].filter(Boolean).join(" "))
    .filter(Boolean);
  const status = typeof failure?.code === "number" ? `SendGrid answered ${failure.code}` : null;
  const base = failure?.message || (error instanceof Error ? error.message : "Unknown error");
  return [status ?? base, ...details].join(": ");
}

/** What to tell the person who sent it, when a message did not go. */
export function failureMessage(result: SendResult): string {
  return result.error ? `The email could not be sent. ${result.error.replace(/\.?$/, ".")}` : "The email could not be sent.";
}

type Envelope = {
  fromEmail: string;
  fromName?: string;
  replyTo?: string;
  /** A chair's own SendGrid key. Absent means the platform's. */
  chairKey?: string | null;
};

async function deliver(message: Omit<OutgoingEmail, "sender" | "fromName" | "replyTo" | "button" | "plain">, envelope: Envelope): Promise<SendResult> {
  const { fromEmail, fromName, replyTo, chairKey } = envelope;
  const platformKey = env().SENDGRID_API_KEY;
  const fake = env().SERVICES_MODE === "fake";
  const from = fromName ? { email: fromEmail, name: fromName } : { email: fromEmail };
  let result: SendResult;
  let providerMessageId: string | undefined;

  try {
    if (chairKey) {
      const sent = await chairSendgrid(chairKey).send({
        to: message.to,
        from,
        replyTo,
        subject: message.subject,
        text: message.text,
        html: message.html,
        headers: message.headers,
        trackingSettings: trackingSettings(message.trackOpens),
      });
      providerMessageId = sent.messageId;
      result = { status: "sent" };
    } else if (!platformKey && !fake && env().NODE_ENV === "production") {
      // A live site with no key sends nothing: say so, never "sent".
      logError(`Email not sent (${message.kind})`, "No SendGrid key is set for the platform");
      result = { status: "failed", error: NO_PLATFORM_KEY };
    } else if (!platformKey || fake) {
      if (env().NODE_ENV !== "test" && !fake) {
        // Never the address: email addresses stay out of the server log.
        logInfo(`[email not sent: no SendGrid key] ${message.kind}`);
      }
      const refused = fake ? fakeWorld().refuseMail[message.to] : undefined;
      if (refused) throw Object.assign(new Error("Forbidden"), { code: 403, response: { body: { errors: [{ message: refused, field: "from" }] } } });
      if (fake) {
        fakeWorld().sent.push({
          via: "platform",
          keyLast4: null,
          from: fromEmail,
          fromName: fromName ?? null,
          replyTo: replyTo ?? null,
          to: message.to,
          subject: message.subject,
          text: message.text,
          html: message.html,
          headers: message.headers ?? {},
          tracking: trackingSettings(message.trackOpens),
        });
      }
      result = { status: "logged" };
    } else {
      sendgrid.setApiKey(platformKey);
      const [response] = await sendgrid.send({
        to: message.to,
        from,
        replyTo,
        subject: message.subject,
        text: message.text,
        html: message.html,
        headers: message.headers,
        trackingSettings: trackingSettings(message.trackOpens),
      });
      providerMessageId = String(response.headers["x-message-id"] ?? "") || undefined;
      result = { status: "sent" };
    }
  } catch (error) {
    // SendGrid's error text can be long; keep the reason, never the key.
    const reason = sendgridReason(error);
    logError(`Email failed (${message.kind})`, reason);
    result = { status: "failed", error: reason.slice(0, 500) };
  }

  await platformDb().insert(schema.emailLog).values({
    siteId: message.siteId ?? null,
    kind: message.kind,
    toEmail: message.to,
    fromEmail,
    fromName,
    replyTo,
    subject: message.subject,
    status: result.status,
    providerMessageId,
    error: result.error,
  });
  return result;
}

/** The platform's own name and mark, with where to write. */
function platformBrand(): EmailBrand {
  const contact = platformContactEmail();
  return {
    name: PLATFORM.name,
    logoUrl: `${appOrigin()}${PLATFORM.logo}`,
    footer: [platformCredit(new Date().getFullYear()), contact ? `Questions? Write to ${contact}` : ""],
  };
}

/** A site's name and its address. Never the platform's: a visitor meets the chair's site. */
async function siteBrand(siteId: string): Promise<EmailBrand> {
  const [site] = await platformDb()
    .select({ id: schema.sites.id, slug: schema.sites.slug, name: schema.sites.name, kind: schema.sites.kind })
    .from(schema.sites)
    .where(eq(schema.sites.id, siteId))
    .limit(1);
  if (!site) return { name: "", footer: [] };
  // The platform's own site lives on the main domain itself.
  const address = isMainSite(site) ? env().PLATFORM_ROOT_DOMAIN : await primaryAddress(site);
  return { name: site.name, footer: [site.name, address] };
}

/** The HTML part: the message's own, none for a plain note, or the shared layout around its text. */
function htmlPart(message: Pick<OutgoingEmail, "html" | "plain" | "subject" | "text" | "button">, brand: EmailBrand): string | undefined {
  if (message.html) return message.html;
  if (message.plain) return undefined;
  return emailHtml({ brand, subject: message.subject, text: message.text, button: message.button });
}

/**
 * Platform email: from one of the platform's own addresses, with the
 * platform's key. A message that names nobody as its sender carries the
 * platform's name, so an inbox never shows a bare address.
 */
export async function sendEmail(message: OutgoingEmail): Promise<SendResult> {
  const { sender, fromName, replyTo, button, plain, ...rest } = message;
  return deliver(
    { ...rest, html: htmlPart({ ...rest, button, plain }, platformBrand()) },
    {
      fromEmail: platformSenders()[sender],
      fromName: fromName ?? PLATFORM.name,
      // A reply goes to whoever the message names, or to the platform's team: never into an address nobody reads.
      replyTo: replyTo ?? platformContactEmail() ?? undefined,
    },
  );
}

export type SiteEmail = {
  siteId: string;
  kind: string;
  to: string;
  /** Which platform address to use while the site sends from "our address". */
  sender: "invite" | "noreply";
  subject: string;
  text: string;
  html?: string;
  /** The words on the button the message's main link is drawn as. */
  button?: string;
  headers?: Record<string, string>;
  trackOpens?: boolean;
};

/**
 * Email a site sends in its chair's name: invitations, confirmations and
 * notices. The sender's name is the chair's and replies go where the chair
 * chose, or to the chair (see `resolveSiteSender`). It comes from the
 * chair's own domain, through their own SendGrid key, only while that is
 * switched on, connected, chosen and confirmed (see email-settings.ts);
 * otherwise from the platform's address.
 */
export async function sendSiteEmail(message: SiteEmail): Promise<SendResult> {
  const { sender, button, ...rest } = message;
  const [envelope, brand] = await Promise.all([resolveSiteSender(message.siteId, sender), siteBrand(message.siteId)]);
  return deliver({ ...rest, html: htmlPart({ ...rest, button }, brand) }, envelope);
}
