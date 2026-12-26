import "server-only";
import { createPublicKey, createVerify, type KeyObject } from "node:crypto";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { markUnsubscribed } from "@/features/admin/outreach/store";
import { platformDb, schema } from "@/server/db/client";
import { env } from "@/server/env";
import { logError } from "@/server/log";

/**
 * What became of a message after SendGrid took it.
 *
 * "Sent" in the email log means only that SendGrid accepted a message.
 * Whether it reached an inbox, bounced, was dropped or was marked as spam
 * is told afterwards, by SendGrid's Event Webhook, to
 * `/api/sendgrid/events`. Anyone can post there, so nothing is believed
 * that SendGrid did not sign: the body is checked exactly as it arrived,
 * against the public key SendGrid shows beside "Signed Event Webhook".
 *
 * SendGrid's Event Webhook as documented in December 2026: the body is a
 * JSON array of events; the signature is ECDSA over SHA-256 of the
 * timestamp header followed by the raw body, Base64 of its ASN.1 form, in
 * `X-Twilio-Email-Event-Webhook-Signature`, with the timestamp in
 * `X-Twilio-Email-Event-Webhook-Timestamp`.
 */

export const SIGNATURE_HEADER = "x-twilio-email-event-webhook-signature";
export const TIMESTAMP_HEADER = "x-twilio-email-event-webhook-timestamp";

export type Delivery = "deferred" | "delivered" | "bounced" | "dropped" | "spam";

/** The key as SendGrid shows it (Base64 of the key alone) or as a PEM file. Null when it is not a key. */
function readKey(value: string): KeyObject | null {
  const typed = value.trim();
  if (!typed) return null;
  try {
    if (typed.includes("BEGIN")) return createPublicKey(typed);
    return createPublicKey({ key: Buffer.from(typed.replace(/\s+/g, ""), "base64"), format: "der", type: "spki" });
  } catch {
    return null;
  }
}

/** True when SendGrid signed this body with the key that goes with `publicKey`. `body` must be the request exactly as it arrived. */
export function signedBySendgrid(body: string, signature: string | null, timestamp: string | null, publicKey: string): boolean {
  if (!signature || !timestamp) return false;
  const key = readKey(publicKey);
  if (!key) return false;
  try {
    return createVerify("sha256").update(timestamp, "utf8").update(body, "utf8").verify({ key, dsaEncoding: "der" }, signature, "base64");
  } catch {
    return false;
  }
}

/** A later word replaces an earlier one, never the other way: a message that bounced is not "delivered" again by a late event. */
const RANK: Record<Delivery, number> = { deferred: 1, delivered: 2, bounced: 3, dropped: 3, spam: 4 };

/** Which outcomes a new one may replace. */
function replaceable(next: Delivery): Delivery[] {
  return (Object.keys(RANK) as Delivery[]).filter((current) => RANK[current] <= RANK[next]);
}

type Outcome = { messageId: string; email: string; delivery: Delivery; at: Date; detail: string | null };

const text = (value: unknown, max: number): string => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

/**
 * One event as an outcome, or null for an event that says nothing about
 * delivery (an open, a click) or cannot be read. The message is named by
 * the id SendGrid gave when it took the message: an event's
 * `sg_message_id` begins with it, up to the first full stop.
 */
export function readEvent(raw: unknown): Outcome | null {
  if (!raw || typeof raw !== "object") return null;
  const event = raw as Record<string, unknown>;
  const name = text(event.event, 40).toLowerCase().replace(/\s+/g, "");
  const delivery: Delivery | null =
    name === "delivered" ? "delivered" : name === "deferred" ? "deferred" : name === "bounce" ? "bounced" : name === "dropped" ? "dropped" : name === "spamreport" ? "spam" : null;
  if (!delivery) return null;
  const messageId = text(event.sg_message_id, 500).split(".")[0];
  const email = text(event.email, 254).toLowerCase();
  if (!messageId || !email) return null;
  const seconds = Number(event.timestamp);
  const at = Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000) : new Date();
  // SendGrid's own reason, shortened. A soft bounce ("blocked") says so: the address may still be good.
  const reason = text(event.reason, 300) || text(event.response, 300);
  const blocked = delivery === "bounced" && text(event.type, 20).toLowerCase() === "blocked";
  const detail = [blocked ? "Blocked for now" : "", reason].filter(Boolean).join(": ") || null;
  return { messageId, email, delivery, at, detail };
}

/** Writes down what SendGrid said about each message it names. Returns how many messages changed. */
export async function recordDelivery(events: unknown[]): Promise<number> {
  const log = schema.emailLog;
  let changed = 0;
  for (const raw of events) {
    const outcome = readEvent(raw);
    if (!outcome) continue;
    const rows = await platformDb()
      .update(log)
      .set({ delivery: outcome.delivery, deliveryAt: outcome.at, deliveryDetail: outcome.detail })
      .where(and(eq(log.providerMessageId, outcome.messageId), eq(log.toEmail, outcome.email), or(isNull(log.delivery), inArray(log.delivery, replaceable(outcome.delivery)))))
      .returning({ kind: log.kind });
    changed += rows.length;
    // Somebody who calls outreach spam gets no more of it, whether or not they pressed Unsubscribe.
    if (outcome.delivery === "spam" && rows.some((row) => row.kind.startsWith("outreach_"))) {
      const chairs = await platformDb()
        .select({ id: schema.outreachChairs.id })
        .from(schema.outreachChairs)
        .where(and(eq(schema.outreachChairs.email, outcome.email), isNull(schema.outreachChairs.unsubscribedAt)));
      for (const chair of chairs) await markUnsubscribed(chair.id, { actorUserId: null, how: "marked as spam" }, outcome.at);
    }
  }
  return changed;
}

/**
 * The answer to a post at `/api/sendgrid/events`: 200 once what it says is
 * kept, 400 for anything SendGrid did not sign or that is not a list of
 * events, 503 while no key is set (so SendGrid tries again later).
 */
export async function handleSendgridEvents(body: string, signature: string | null, timestamp: string | null): Promise<number> {
  const publicKey = env().SENDGRID_WEBHOOK_PUBLIC_KEY?.trim() ?? "";
  if (!publicKey) return 503;
  if (!signedBySendgrid(body, signature, timestamp, publicKey)) return 400;
  let events: unknown;
  try {
    events = JSON.parse(body);
  } catch {
    return 400;
  }
  if (!Array.isArray(events)) return 400;
  try {
    await recordDelivery(events.slice(0, 5000));
    return 200;
  } catch (error) {
    logError("SendGrid's events could not be kept", error);
    return 500;
  }
}
