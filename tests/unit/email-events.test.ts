import { createSign, generateKeyPairSync } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isInvitation, kindLabel, needsAttention, outcomeOf } from "@/features/admin/email/rules";
import { loadEmailView } from "@/features/admin/email/store";
import { NotAllowedError } from "@/server/auth/guards";
import { platformDb, schema } from "@/server/db/client";
import { handleSendgridEvents, readEvent, recordDelivery, signedBySendgrid } from "@/server/email-events";
import { resetEnvCache } from "@/server/env";
import { resetFakeWorld } from "@/server/services/fake-world";
import { makeSite, makeUser, resetDatabase } from "./helpers";

/** A key pair as SendGrid makes one, and a body signed the way SendGrid signs it. */
const pair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const PUBLIC_KEY = pair.publicKey.export({ format: "der", type: "spki" }).toString("base64");
const sign = (body: string, timestamp: string, key = pair.privateKey) => createSign("sha256").update(timestamp).update(body).sign({ key, dsaEncoding: "der" }, "base64");

async function logged(values: Partial<typeof schema.emailLog.$inferInsert> & { toEmail: string; providerMessageId: string | null }) {
  const [row] = await platformDb()
    .insert(schema.emailLog)
    .values({ kind: "team_invitation", fromEmail: "invitation@platform.test", subject: "You are invited", status: "sent", ...values })
    .returning();
  return row;
}
const rowOf = async (id: number) => (await platformDb().select().from(schema.emailLog).where(eq(schema.emailLog.id, id)))[0];
const event = (name: string, messageId: string, email: string, more: Record<string, unknown> = {}) => ({ event: name, sg_message_id: `${messageId}.recvd-7c9f-1-2A3B.0`, email, timestamp: 1767225600, ...more });

describe("what SendGrid says became of a message", () => {
  beforeEach(async () => {
    await resetDatabase();
    resetFakeWorld();
  });
  afterEach(() => {
    delete process.env.SENDGRID_WEBHOOK_PUBLIC_KEY;
    resetEnvCache();
  });

  it("is believed only when SendGrid signed the body exactly as it arrived", () => {
    const body = JSON.stringify([event("delivered", "abc", "zoe@example.com")]);
    const signature = sign(body, "1767225600");
    expect(signedBySendgrid(body, signature, "1767225600", PUBLIC_KEY)).toBe(true);
    // The key as a PEM file works too.
    expect(signedBySendgrid(body, signature, "1767225600", pair.publicKey.export({ format: "pem", type: "spki" }).toString())).toBe(true);

    expect(signedBySendgrid(`${body} `, signature, "1767225600", PUBLIC_KEY)).toBe(false);
    expect(signedBySendgrid(body, signature, "1767225601", PUBLIC_KEY)).toBe(false);
    expect(signedBySendgrid(body, null, "1767225600", PUBLIC_KEY)).toBe(false);
    expect(signedBySendgrid(body, signature, null, PUBLIC_KEY)).toBe(false);
    expect(signedBySendgrid(body, "not a signature", "1767225600", PUBLIC_KEY)).toBe(false);
    expect(signedBySendgrid(body, signature, "1767225600", "not a key")).toBe(false);
    // Somebody else's key pair signs nothing here.
    const other = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    expect(signedBySendgrid(body, sign(body, "1767225600", other.privateKey), "1767225600", PUBLIC_KEY)).toBe(false);
  });

  it("reads the events that say something about delivery, and no others", () => {
    expect(readEvent(event("delivered", "abc", "Zoe@Example.com"))).toMatchObject({ messageId: "abc", email: "zoe@example.com", delivery: "delivered", detail: null });
    expect(readEvent(event("bounce", "abc", "zoe@example.com", { type: "bounce", reason: "550 5.1.1 No such user" }))).toMatchObject({ delivery: "bounced", detail: "550 5.1.1 No such user" });
    expect(readEvent(event("bounce", "abc", "zoe@example.com", { type: "blocked", reason: "Try later" }))).toMatchObject({ delivery: "bounced", detail: "Blocked for now: Try later" });
    expect(readEvent(event("dropped", "abc", "zoe@example.com", { reason: "Bounced Address" }))).toMatchObject({ delivery: "dropped", detail: "Bounced Address" });
    expect(readEvent(event("deferred", "abc", "zoe@example.com", { response: "400 try again later" }))).toMatchObject({ delivery: "deferred", detail: "400 try again later" });
    // SendGrid writes this one both ways.
    expect(readEvent(event("spamreport", "abc", "zoe@example.com"))?.delivery).toBe("spam");
    expect(readEvent(event("spam report", "abc", "zoe@example.com"))?.delivery).toBe("spam");
    expect(readEvent(event("delivered", "abc", "zoe@example.com"))?.at.toISOString()).toBe("2026-01-01T00:00:00.000Z");

    for (const name of ["processed", "open", "click", "unsubscribe", "group_unsubscribe"]) expect(readEvent(event(name, "abc", "zoe@example.com"))).toBeNull();
    expect(readEvent({ event: "delivered", email: "zoe@example.com" })).toBeNull();
    expect(readEvent({ event: "delivered", sg_message_id: "abc.x" })).toBeNull();
    expect(readEvent(null)).toBeNull();
    expect(readEvent("delivered")).toBeNull();
  });

  it("writes the outcome against the message SendGrid names, for the address it names", async () => {
    const zoe = await logged({ toEmail: "zoe@example.com", providerMessageId: "msg-zoe" });
    const sam = await logged({ toEmail: "sam@example.com", providerMessageId: "msg-sam" });

    expect(await recordDelivery([event("delivered", "msg-zoe", "zoe@example.com"), event("open", "msg-zoe", "zoe@example.com"), event("delivered", "msg-nobody", "x@example.com")])).toBe(1);
    expect(await rowOf(zoe.id)).toMatchObject({ delivery: "delivered", deliveryDetail: null });
    expect((await rowOf(zoe.id)).deliveryAt?.toISOString()).toBe("2026-01-01T00:00:00.000Z");
    expect((await rowOf(sam.id)).delivery).toBeNull();

    // The right id with the wrong address changes nothing.
    expect(await recordDelivery([event("bounce", "msg-sam", "zoe@example.com", { reason: "No such user" })])).toBe(0);
    expect((await rowOf(sam.id)).delivery).toBeNull();
  });

  it("lets a later word replace an earlier one, never the other way", async () => {
    const row = await logged({ toEmail: "zoe@example.com", providerMessageId: "msg-1" });
    const say = (name: string, more: Record<string, unknown> = {}) => recordDelivery([event(name, "msg-1", "zoe@example.com", more)]);

    await say("deferred", { response: "try again later" });
    expect(await rowOf(row.id)).toMatchObject({ delivery: "deferred", deliveryDetail: "try again later" });
    await say("delivered");
    expect(await rowOf(row.id)).toMatchObject({ delivery: "delivered", deliveryDetail: null });
    // A late "deferred" does not undo "delivered".
    expect(await say("deferred")).toBe(0);
    await say("bounce", { type: "bounce", reason: "Mailbox full" });
    expect(await rowOf(row.id)).toMatchObject({ delivery: "bounced", deliveryDetail: "Mailbox full" });
    expect(await say("delivered")).toBe(0);
    await say("spamreport");
    expect((await rowOf(row.id)).delivery).toBe("spam");
    expect(await say("bounce", { reason: "x" })).toBe(0);
    expect((await rowOf(row.id)).delivery).toBe("spam");
  });

  it("stops outreach to a chair who marked it as spam, and to nobody for any other message", async () => {
    const [cal] = await platformDb().insert(schema.outreachChairs).values({ email: "cal@chairs.test", name: "Cal Chair" }).returning();
    const [dee] = await platformDb().insert(schema.outreachChairs).values({ email: "dee@chairs.test", name: "Dee Chair" }).returning();
    await logged({ toEmail: "cal@chairs.test", providerMessageId: "out-1", kind: "outreach_invitation" });
    await logged({ toEmail: "dee@chairs.test", providerMessageId: "inv-1", kind: "chair_invitation" });

    await recordDelivery([event("spamreport", "out-1", "cal@chairs.test"), event("spamreport", "inv-1", "dee@chairs.test"), event("bounce", "out-1", "cal@chairs.test")]);
    const chairs = await platformDb().select().from(schema.outreachChairs).orderBy(asc(schema.outreachChairs.email));
    expect(chairs.find((chair) => chair.id === cal.id)?.unsubscribedAt?.toISOString()).toBe("2026-01-01T00:00:00.000Z");
    // An invitation she asked for is not outreach: Dee stays on the list.
    expect(chairs.find((chair) => chair.id === dee.id)?.unsubscribedAt).toBeNull();
    const [audit] = await platformDb().select().from(schema.auditLog).where(eq(schema.auditLog.action, "outreach.unsubscribed"));
    expect(audit).toMatchObject({ actorUserId: null, targetId: cal.id, metadata: { how: "marked as spam" } });
  });

  it("answers the endpoint: not set up, not signed, not a list, kept", async () => {
    const row = await logged({ toEmail: "zoe@example.com", providerMessageId: "msg-9" });
    const body = JSON.stringify([event("delivered", "msg-9", "zoe@example.com")]);
    const stamp = "1767225600";

    // No key: nothing is believed, and SendGrid is told to try again later.
    expect(await handleSendgridEvents(body, sign(body, stamp), stamp)).toBe(503);
    process.env.SENDGRID_WEBHOOK_PUBLIC_KEY = PUBLIC_KEY;
    resetEnvCache();

    expect(await handleSendgridEvents(body, "forged", stamp)).toBe(400);
    expect(await handleSendgridEvents(body, null, null)).toBe(400);
    expect((await rowOf(row.id)).delivery).toBeNull();
    const notList = JSON.stringify({ event: "delivered" });
    expect(await handleSendgridEvents(notList, sign(notList, stamp), stamp)).toBe(400);
    expect(await handleSendgridEvents("not json", sign("not json", stamp), stamp)).toBe(400);

    expect(await handleSendgridEvents(body, sign(body, stamp), stamp)).toBe(200);
    expect((await rowOf(row.id)).delivery).toBe("delivered");
    // The same post again is harmless.
    expect(await handleSendgridEvents(body, sign(body, stamp), stamp)).toBe(200);
  });
});

describe("the super admin's Email screen", () => {
  beforeEach(async () => {
    await resetDatabase();
    resetFakeWorld();
  });
  afterEach(() => {
    delete process.env.SENDGRID_WEBHOOK_PUBLIC_KEY;
    delete process.env.PLATFORM_CONTACT_EMAIL;
    resetEnvCache();
  });

  const owner = async () => {
    const user = await makeUser("owner@platform.test", { superAdmin: true });
    return { userId: user.id, isSuperAdmin: true, memberships: [] };
  };

  it("says what each message is and what became of it, in plain words", () => {
    expect(kindLabel("team_invitation")).toBe("Team invitation");
    expect(kindLabel("request.confirmation_seat")).toBe("Confirmation: guest seat");
    expect(kindLabel("outreach_invitation_test")).toBe("Test, outreach: invitation");
    expect(kindLabel("something_new")).toBe("something_new");
    expect(["chair_invitation", "event.cohost_invitation", "outreach_invitation", "speaker.link"].every(isInvitation)).toBe(true);
    expect(isInvitation("lead.new")).toBe(false);

    expect(outcomeOf({ status: "sent", delivery: null })).toBe("sent");
    expect(outcomeOf({ status: "sent", delivery: "delivered" })).toBe("delivered");
    expect(outcomeOf({ status: "sent", delivery: "deferred" })).toBe("delayed");
    expect(outcomeOf({ status: "failed", delivery: null })).toBe("failed");
    expect(outcomeOf({ status: "logged", delivery: null })).toBe("not_sent");
    expect((["bounced", "dropped", "spam", "failed"] as const).every(needsAttention)).toBe(true);
    expect((["delivered", "sent", "delayed", "not_sent"] as const).some(needsAttention)).toBe(false);
  });

  it("is the super admin's alone, as themselves", async () => {
    const admin = await owner();
    await expect(loadEmailView({ ...admin, isSuperAdmin: false })).rejects.toBeInstanceOf(NotAllowedError);
    // Viewing as somebody, the super admin is that person.
    await expect(loadEmailView({ ...admin, impersonatedBy: { userId: admin.userId, name: "Owner" } as never })).rejects.toBeInstanceOf(NotAllowedError);
    expect((await loadEmailView(admin)).rows).toEqual([]);
  });

  it("lists the latest messages for every site, newest first, and counts the last 30 days", async () => {
    const admin = await owner();
    const site = await makeSite("alpha");
    const now = new Date("2026-06-15T16:00:00Z");
    const at = (daysAgo: number) => new Date(now.getTime() - daysAgo * 24 * 60 * 60 * 1000);
    await logged({ siteId: site.id, toEmail: "old@example.com", providerMessageId: "m0", delivery: "bounced", createdAt: at(40) });
    await logged({ siteId: site.id, toEmail: "zoe@example.com", providerMessageId: "m1", fromName: "Jane Doe", delivery: "delivered", createdAt: at(3) });
    await logged({ toEmail: "cal@chairs.test", providerMessageId: "m2", kind: "chair_invitation", subject: "Your chair site is ready to set up", delivery: "bounced", deliveryDetail: "550 No such user", createdAt: at(2) });
    await logged({ toEmail: "dee@chairs.test", providerMessageId: null, kind: "welcome", subject: "Welcome", status: "failed", error: "SendGrid answered 403: The from address does not match a verified Sender Identity (from)", createdAt: at(1) });
    await logged({ toEmail: "new@example.com", providerMessageId: "m4", createdAt: at(0) });

    const view = await loadEmailView(admin, now);
    expect(view.rows.map((row) => [row.to, row.what, row.outcome, row.site])).toEqual([
      ["new@example.com", "Team invitation", "sent", ""],
      ["dee@chairs.test", "Welcome", "failed", ""],
      ["cal@chairs.test", "Chair invitation", "bounced", ""],
      ["zoe@example.com", "Team invitation", "delivered", site.name],
      ["old@example.com", "Team invitation", "bounced", site.name],
    ]);
    expect(view.rows[1].detail).toContain("does not match a verified Sender Identity");
    expect(view.rows[2].detail).toBe("550 No such user");
    // In the super admin's time zone (New York when they chair no site).
    expect(view.rows[0].when).toBe("Jun 15, 2026, 12:00 PM");
    // The message from 40 days ago is listed and not counted.
    expect(view.counts).toEqual({ delivered: 1, sent: 1, delayed: 0, bounced: 1, dropped: 0, spam: 0, failed: 1, not_sent: 0 });
  });

  it("says where email comes from, where replies go, and whether SendGrid reports back", async () => {
    const admin = await owner();
    expect(await loadEmailView(admin)).toMatchObject({
      reporting: false,
      webhookAddress: "https://app.platform.test/api/sendgrid/events",
      senders: { invitation: "invitation@platform.test", outreach: "invitation@platform.test", notices: "noreply@platform.test", replies: null },
    });
    process.env.SENDGRID_WEBHOOK_PUBLIC_KEY = PUBLIC_KEY;
    process.env.PLATFORM_CONTACT_EMAIL = "support@platform.test";
    resetEnvCache();
    expect(await loadEmailView(admin)).toMatchObject({ reporting: true, senders: { replies: "support@platform.test" } });
  });
});
