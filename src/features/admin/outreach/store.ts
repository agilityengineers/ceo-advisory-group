import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, gt, inArray, ne } from "drizzle-orm";
import { memberSinceByEmail, stageOfChair } from "@/server/add-ons";
import { recordAudit } from "@/server/audit";
import { NotAllowedError } from "@/server/auth/guards";
import type { Viewer } from "@/server/auth/viewer";
import { platformDb, schema, type Db, type SiteTx } from "@/server/db/client";
import { freshChairInviteLink, waitingChairInvitation } from "@/server/chair-sites";
import { platformPostalAddress } from "@/server/env";
import { appOrigin } from "@/server/invitations";
import { logInvite } from "@/server/invite-links";
import { sendEmail } from "@/server/services/email";
import {
  chairSchema,
  DEFAULT_QUESTIONS,
  fillPlaceholders,
  firstNameOf,
  IMPORT_LIMITS,
  linksNeeded,
  placeText,
  questionsSchema,
  readChairList,
  readInviteList,
  SEND_LIMIT,
  unsubscribeHeaders,
  withUnsubscribe,
  type ChairInput,
  type OutreachKind,
  type OutreachStage,
  type SendInput,
  type SkippedLine,
} from "./rules";

/**
 * Chair outreach: the super admin's list of chairs, where each stands,
 * the messages sent to them and the links in those messages. Everything
 * here is the platform's own data. Each function that changes something
 * checks that the person asking is the super admin, whatever the page or
 * action in front of it already checked.
 */

/** A problem to show the super admin as it is. */
export class OutreachError extends Error {
  constructor(
    message: string,
    readonly field?: string,
  ) {
    super(message);
    this.name = "OutreachError";
  }
}

function superAdminOnly(actor: Viewer | null | undefined): Viewer {
  if (!actor?.isSuperAdmin) throw new NotAllowedError();
  return actor;
}

type ChairRow = typeof schema.outreachChairs.$inferSelect;

export type OutreachChair = {
  id: string;
  name: string | null;
  email: string;
  place: string;
  stage: OutreachStage;
  /** The stage was set by hand with the More button. */
  setByHand: boolean;
  unsubscribed: boolean;
  lastMessage: { kind: OutreachKind; at: Date } | null;
  /** The add-ons introduced to them, in the order they were first introduced. */
  addOns: string[];
  feedback: { question: string; answer: string }[] | null;
  feedbackAt: Date | null;
  /** The site they made through their join link, if they did. */
  joinedSiteId: string | null;
};

/** Every chair on the list, with where they stand worked out now. */
export async function loadOutreachChairs(): Promise<OutreachChair[]> {
  const db = platformDb();
  const chairs = await db.select().from(schema.outreachChairs).orderBy(asc(schema.outreachChairs.createdAt), asc(schema.outreachChairs.email));
  if (chairs.length === 0) return [];
  const [since, messages, addOns] = await Promise.all([
    memberSinceByEmail(chairs.map((c) => c.email)),
    db
      .select({
        chairId: schema.outreachMessages.chairId,
        kind: schema.outreachMessages.kind,
        addOnId: schema.outreachMessages.addOnId,
        createdAt: schema.outreachMessages.createdAt,
      })
      .from(schema.outreachMessages)
      // A message that could not be sent never reached them.
      .where(ne(schema.outreachMessages.status, "failed"))
      .orderBy(asc(schema.outreachMessages.createdAt), asc(schema.outreachMessages.id)),
    db.select({ id: schema.addOns.id, name: schema.addOns.name }).from(schema.addOns),
  ]);
  const addOnName = new Map(addOns.map((a) => [a.id, a.name]));

  return chairs.map((chair) => {
    const theirs = messages.filter((m) => m.chairId === chair.id);
    const last = theirs.at(-1);
    const introduced: string[] = [];
    for (const message of theirs) {
      const name = message.addOnId ? addOnName.get(message.addOnId) : undefined;
      if (message.kind === "addon" && name && !introduced.includes(name)) introduced.push(name);
    }
    const stage = stageOfChair(chair, since.get(chair.email) ?? null);
    return {
      id: chair.id,
      name: chair.name,
      email: chair.email,
      place: placeText(chair.city, chair.state),
      stage,
      setByHand: chair.stageOverride !== null && stage === chair.stageOverride,
      unsubscribed: chair.unsubscribedAt !== null,
      lastMessage: last ? { kind: last.kind, at: last.createdAt } : null,
      addOns: introduced,
      feedback: chair.feedback,
      feedbackAt: chair.feedbackAt,
      joinedSiteId: chair.joinedSiteId,
    };
  });
}

export function stageCounts(chairs: OutreachChair[]): Record<OutreachStage, number> {
  const counts: Record<OutreachStage, number> = { invited: 0, joined: 0, feedback: 0 };
  for (const chair of chairs) counts[chair.stage] += 1;
  return counts;
}

/** The feedback questions as they stand. */
export async function loadQuestions(db: Db | SiteTx = platformDb()): Promise<string[]> {
  const rows = await db.select().from(schema.outreachSettings).limit(1);
  const saved = rows[0]?.questions;
  return Array.isArray(saved) && saved.length > 0 ? saved : [...DEFAULT_QUESTIONS];
}

// ---------------------------------------------------------------- the list

export async function addChair(actor: Viewer, input: ChairInput): Promise<OutreachChair["id"]> {
  superAdminOnly(actor);
  const chair = chairSchema.parse(input);
  const inserted = await platformDb()
    .insert(schema.outreachChairs)
    .values({ name: chair.name, email: chair.email, city: chair.city || null, state: chair.state || null, addedByUserId: actor.userId })
    .onConflictDoNothing({ target: schema.outreachChairs.email })
    .returning({ id: schema.outreachChairs.id });
  if (!inserted[0]) throw new OutreachError("That chair is already on your list.", "email");
  await recordAudit({
    actorUserId: actor.userId,
    action: "outreach.chair_added",
    targetType: "outreach_chair",
    targetId: inserted[0].id,
    metadata: { email: chair.email },
  });
  return inserted[0].id;
}

export type ImportReport = { added: number; skipped: SkippedLine[] };

/**
 * Imports a list of chairs from a CSV file. Lines without a usable email
 * address, addresses that appear twice and chairs already on the list are
 * skipped, each with the reason.
 */
export async function importChairs(actor: Viewer, file: { size: number; text: string }): Promise<ImportReport> {
  superAdminOnly(actor);
  if (file.size > IMPORT_LIMITS.bytes) throw new OutreachError("That file is larger than 1 MB. Split the list and import each part.");
  const read = readChairList(file.text);
  if (read.tooMany) throw new OutreachError("That list has more than 2,000 chairs. Split it and import each part.");
  if (read.chairs.length === 0 && read.skipped.length === 0) throw new OutreachError("That file has no chairs in it.");

  const db = platformDb();
  const emails = read.chairs.map((c) => c.email);
  const known = new Set(
    emails.length > 0
      ? (await db.select({ email: schema.outreachChairs.email }).from(schema.outreachChairs).where(inArray(schema.outreachChairs.email, emails))).map(
          (r) => r.email,
        )
      : [],
  );
  const skipped = [...read.skipped];
  const fresh = read.chairs.filter((chair) => {
    if (!known.has(chair.email)) return true;
    skipped.push({ line: chair.line, reason: "is already on your list" });
    return false;
  });

  let added = 0;
  for (let start = 0; start < fresh.length; start += 200) {
    const batch = fresh.slice(start, start + 200);
    const inserted = await db
      .insert(schema.outreachChairs)
      .values(
        batch.map((chair) => ({
          name: chair.name || null,
          email: chair.email,
          city: chair.city || null,
          state: chair.state || null,
          addedByUserId: actor.userId,
        })),
      )
      .onConflictDoNothing({ target: schema.outreachChairs.email })
      .returning({ email: schema.outreachChairs.email });
    added += inserted.length;
    const landed = new Set(inserted.map((r) => r.email));
    for (const chair of batch) if (!landed.has(chair.email)) skipped.push({ line: chair.line, reason: "is already on your list" });
  }
  skipped.sort((a, b) => a.line - b.line);
  await recordAudit({
    actorUserId: actor.userId,
    action: "outreach.chairs_imported",
    targetType: "outreach_chair",
    metadata: { added, skipped: skipped.length },
  });
  return { added, skipped };
}

async function findChair(chairId: string): Promise<ChairRow> {
  const rows = await platformDb().select().from(schema.outreachChairs).where(eq(schema.outreachChairs.id, chairId)).limit(1);
  if (!rows[0]) throw new OutreachError("That chair is no longer on your list.");
  return rows[0];
}

/** Sets a chair's stage by hand. It holds until the chair moves on past it on their own. */
export async function setChairStage(actor: Viewer, chairId: string, stage: OutreachStage, now: Date = new Date()) {
  superAdminOnly(actor);
  const chair = await findChair(chairId);
  await platformDb()
    .update(schema.outreachChairs)
    .set({ stageOverride: stage, stageOverrideAt: now, updatedAt: now })
    .where(eq(schema.outreachChairs.id, chair.id));
  await recordAudit({
    actorUserId: actor.userId,
    action: "outreach.stage_set",
    targetType: "outreach_chair",
    targetId: chair.id,
    metadata: { stage, before: chair.stageOverride },
  });
}

/** Marks a chair unsubscribed. They stay on the list and get no more outreach. */
export async function markUnsubscribed(chairId: string, by: { actorUserId: string | null; how: string }, now: Date = new Date()) {
  const updated = await platformDb()
    .update(schema.outreachChairs)
    .set({ unsubscribedAt: now, updatedAt: now })
    .where(eq(schema.outreachChairs.id, chairId))
    .returning({ id: schema.outreachChairs.id });
  if (!updated[0]) return false;
  await recordAudit({
    actorUserId: by.actorUserId,
    action: "outreach.unsubscribed",
    targetType: "outreach_chair",
    targetId: chairId,
    metadata: { how: by.how },
  });
  return true;
}

export async function unsubscribeChair(actor: Viewer, chairId: string, now: Date = new Date()) {
  superAdminOnly(actor);
  const chair = await findChair(chairId);
  if (chair.unsubscribedAt) return;
  await markUnsubscribed(chair.id, { actorUserId: actor.userId, how: "by the super admin" }, now);
}

/** Takes a chair off the list, with their messages and links. A site they made stays. */
export async function removeChair(actor: Viewer, chairId: string) {
  superAdminOnly(actor);
  const chair = await findChair(chairId);
  await platformDb().delete(schema.outreachChairs).where(eq(schema.outreachChairs.id, chair.id));
  await recordAudit({
    actorUserId: actor.userId,
    action: "outreach.chair_removed",
    targetType: "outreach_chair",
    targetId: chair.id,
    metadata: { email: chair.email },
  });
}

export async function saveQuestions(actor: Viewer, questions: string[]): Promise<string[]> {
  superAdminOnly(actor);
  const clean = questionsSchema.parse(questions);
  await platformDb()
    .insert(schema.outreachSettings)
    .values({ id: 1, questions: clean, updatedByUserId: actor.userId })
    .onConflictDoUpdate({ target: schema.outreachSettings.id, set: { questions: clean, updatedByUserId: actor.userId, updatedAt: new Date() } });
  await recordAudit({ actorUserId: actor.userId, action: "outreach.questions_saved", metadata: { count: clean.length } });
  return clean;
}

// ---------------------------------------------------------------- links

export const LINK_DAYS = 60;
export type LinkPurpose = "join" | "feedback" | "unsubscribe";

export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** A new link for one chair. Only its hash is kept; the token itself goes into the message and nowhere else. */
export async function issueLink(
  input: { chairId: string; purpose: LinkPurpose; sentByUserId: string | null; now?: Date },
  db: Db | SiteTx = platformDb(),
): Promise<string> {
  const now = input.now ?? new Date();
  const token = randomBytes(32).toString("base64url");
  await db.insert(schema.outreachTokens).values({
    chairId: input.chairId,
    purpose: input.purpose,
    tokenHash: hashToken(token),
    expiresAt: new Date(now.getTime() + LINK_DAYS * 24 * 60 * 60 * 1000),
    sentByUserId: input.sentByUserId,
  });
  return token;
}

export function linkAddress(purpose: LinkPurpose, token: string): string {
  return `${appOrigin()}/outreach/${purpose}/${token}`;
}

export function oneClickAddress(token: string): string {
  return `${linkAddress("unsubscribe", token)}/one-click`;
}

export type FoundLink = { token: typeof schema.outreachTokens.$inferSelect; chair: ChairRow };

/** The chair a link belongs to, while it still works. */
export async function findLink(purpose: LinkPurpose, token: string, now: Date = new Date()): Promise<FoundLink | null> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const rows = await platformDb()
    .select({ token: schema.outreachTokens, chair: schema.outreachChairs })
    .from(schema.outreachTokens)
    .innerJoin(schema.outreachChairs, eq(schema.outreachChairs.id, schema.outreachTokens.chairId))
    .where(
      and(
        eq(schema.outreachTokens.tokenHash, hashToken(token)),
        eq(schema.outreachTokens.purpose, purpose),
        gt(schema.outreachTokens.expiresAt, now),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

// ---------------------------------------------------------------- sending

type Recipient = { id: string; name: string | null; email: string; joinedSiteId?: string | null };

export type Recipients = {
  /** Who it goes to: subscribed chairs on the list, then addresses not on it yet. */
  chairs: Recipient[];
  newEmails: string[];
  /** Unsubscribed chairs it would have gone to. */
  unsubscribed: number;
  /** Lines of "Chairs to invite" that are not email addresses. */
  invalid: string[];
};

export async function resolveRecipients(input: SendInput): Promise<Recipients> {
  const all = await loadOutreachChairs();
  const picked = new Set(input.picked);
  let targets: OutreachChair[];
  let newEmails: string[] = [];
  let invalid: string[] = [];

  if (input.kind === "invitation") {
    const typed = readInviteList(input.invite);
    invalid = typed.invalid;
    const byEmail = new Map(all.map((chair) => [chair.email, chair]));
    newEmails = typed.emails.filter((email) => !byEmail.has(email));
    const typedOnList = new Set(typed.emails.filter((email) => byEmail.has(email)));
    targets = all.filter((chair) => picked.has(chair.id) || typedOnList.has(chair.email));
  } else if (input.to === "picked") {
    targets = all.filter((chair) => picked.has(chair.id));
  } else if (input.kind === "feedback") {
    targets = all.filter((chair) => chair.stage === "joined");
  } else if (input.to === "feedback") {
    targets = all.filter((chair) => chair.stage === "feedback");
  } else {
    targets = all.filter((chair) => chair.stage === "joined" || chair.stage === "feedback");
  }

  const unsubscribed = targets.filter((chair) => chair.unsubscribed).length;
  return {
    chairs: targets.filter((chair) => !chair.unsubscribed).map(({ id, name, email, joinedSiteId }) => ({ id, name, email, joinedSiteId })),
    newEmails,
    unsubscribed,
    invalid,
  };
}

async function addOnFor(input: SendInput) {
  if (input.kind !== "addon" || !input.addOnId) return null;
  const rows = await platformDb().select().from(schema.addOns).where(eq(schema.addOns.id, input.addOnId)).limit(1);
  if (!rows[0]) throw new OutreachError("That add-on no longer exists. Choose another.", "addOnId");
  return rows[0];
}

function countOf(recipients: Recipients): number {
  return recipients.chairs.length + recipients.newEmails.length;
}

function checkCount(recipients: Recipients) {
  const count = countOf(recipients);
  if (count > SEND_LIMIT) throw new OutreachError(`That is ${count.toLocaleString("en-US")} chairs. Send to ${SEND_LIMIT} or fewer at a time.`);
  if (count === 0) {
    throw new OutreachError(
      recipients.unsubscribed > 0 ? "Everyone you chose has unsubscribed, so there is nobody to send this to." : "There is nobody to send this to yet. Choose who it goes to.",
    );
  }
}

export type SendPreview = {
  count: number;
  unsubscribed: number;
  invalid: string[];
  example: { to: string; subject: string; text: string };
};

/** What "Review and send" shows: how many chairs it goes to, and the message as the first of them gets it. */
export async function previewSend(actor: Viewer, input: SendInput): Promise<SendPreview> {
  superAdminOnly(actor);
  await addOnFor(input);
  const recipients = await resolveRecipients(input);
  checkCount(recipients);
  const first = recipients.chairs[0] ?? { id: "", name: null, email: recipients.newEmails[0] };
  const sample = (purpose: LinkPurpose) => linkAddress(purpose, "a-link-for-this-chair-only");
  const fill = { firstName: firstNameOf(first.name), joinLink: sample("join"), feedbackLink: sample("feedback") };
  return {
    count: countOf(recipients),
    unsubscribed: recipients.unsubscribed,
    invalid: recipients.invalid,
    example: {
      to: first.name ? `${first.name} <${first.email}>` : first.email,
      subject: fillPlaceholders(input.subject, fill),
      text: withUnsubscribe(fillPlaceholders(input.body, fill), sample("unsubscribe"), platformPostalAddress()),
    },
  };
}

export type SendReport = {
  sent: number;
  skipped: number;
  failed: number;
  added: number;
  invalid: string[];
  /** Why messages did not go, in SendGrid's words, each reason once. */
  problems: string[];
};

const EMAIL_KIND: Record<OutreachKind, string> = {
  invitation: "outreach_invitation",
  feedback: "outreach_feedback",
  addon: "outreach_addon",
};

/**
 * The [Join link] for one chair. A chair who already made their site
 * through it, and has not signed in yet, gets a new link to set their
 * password on that site instead: the join link would only tell them
 * their site is made. Anyone else gets a join link of their own.
 */
async function joinLinkFor(chair: Recipient, link: (purpose: LinkPurpose) => Promise<string>): Promise<string> {
  if (chair.joinedSiteId) {
    const waiting = await waitingChairInvitation(chair.joinedSiteId, chair.email);
    if (waiting) {
      const fresh = await freshChairInviteLink(waiting.invitationId);
      logInvite("resent", waiting.invitationId, "chair, outreach reminder");
      return fresh;
    }
  }
  return linkAddress("join", await link("join"));
}

/** One message to one chair, with its links and its unsubscribe line, written down against them. */
async function deliver(actor: Viewer, chair: Recipient, message: Pick<SendInput, "kind" | "subject" | "body">, addOnId: string | null, now: Date) {
  const needs = linksNeeded(message);
  const link = (purpose: LinkPurpose) => issueLink({ chairId: chair.id, purpose, sentByUserId: actor.userId, now });
  const unsubscribe = await link("unsubscribe");
  const fill = {
    firstName: firstNameOf(chair.name),
    joinLink: needs.join ? await joinLinkFor(chair, link) : undefined,
    feedbackLink: needs.feedback ? linkAddress("feedback", await link("feedback")) : undefined,
  };
  const subject = fillPlaceholders(message.subject, fill);
  const result = await sendEmail({
    kind: EMAIL_KIND[message.kind],
    to: chair.email,
    sender: "chairInvite",
    // A note from one chair to another, not a notice from a system.
    plain: true,
    fromName: actor.name,
    replyTo: actor.email,
    subject,
    text: withUnsubscribe(fillPlaceholders(message.body, fill), linkAddress("unsubscribe", unsubscribe), platformPostalAddress()),
    headers: unsubscribeHeaders(oneClickAddress(unsubscribe)),
    // Outreach is the one kind of mail that counts opens. Its links are
    // never rewritten: the join link is a chair's invitation.
    trackOpens: true,
  });
  await platformDb().insert(schema.outreachMessages).values({
    chairId: chair.id,
    kind: message.kind,
    addOnId,
    status: result.status,
    subject: subject.slice(0, 200),
    sentByUserId: actor.userId,
    createdAt: now,
  });
  return result;
}

/**
 * The invitation to somebody who asked for one on a dashboard's page: they
 * join the list at Invited if they are not on it, and get the usual join
 * link. Unlike outreach nobody asked for, it may go to a person who had
 * unsubscribed before they asked: once, as the answer to their request
 * (`answersUnsubscribed`). They stay unsubscribed.
 */
export async function inviteWhoAsked(
  actor: Viewer,
  person: { name: string; email: string; city: string | null; state: string | null },
  message: { subject: string; body: string },
  options: { answersUnsubscribed: (unsubscribedAt: Date) => boolean; now?: Date },
) {
  superAdminOnly(actor);
  const now = options.now ?? new Date();
  const db = platformDb();
  await db
    .insert(schema.outreachChairs)
    .values({ ...person, name: person.name.slice(0, 120), addedByUserId: actor.userId })
    .onConflictDoNothing({ target: schema.outreachChairs.email });
  const [chair] = await db.select().from(schema.outreachChairs).where(eq(schema.outreachChairs.email, person.email));
  if (chair.unsubscribedAt && !options.answersUnsubscribed(chair.unsubscribedAt)) {
    throw new OutreachError("They have unsubscribed, so no invitation can be sent to them.");
  }
  return deliver(actor, { ...chair, name: chair.name ?? person.name }, { kind: "invitation", ...message }, null, now);
}

/**
 * Sends one message to each chair it goes to, so nobody sees another
 * chair's address. Unsubscribed chairs are skipped whatever the form
 * said. Each message is logged against its chair.
 */
export async function sendOutreach(actor: Viewer, input: SendInput, now: Date = new Date()): Promise<SendReport> {
  superAdminOnly(actor);
  const addOn = await addOnFor(input);
  const recipients = await resolveRecipients(input);
  checkCount(recipients);

  const db = platformDb();
  let added = 0;
  const all: Recipient[] = [...recipients.chairs];
  if (recipients.newEmails.length > 0) {
    // New addresses join the list at Invited.
    const inserted = await db
      .insert(schema.outreachChairs)
      .values(recipients.newEmails.map((email) => ({ email, addedByUserId: actor.userId })))
      .onConflictDoNothing({ target: schema.outreachChairs.email })
      .returning({ id: schema.outreachChairs.id, name: schema.outreachChairs.name, email: schema.outreachChairs.email });
    added = inserted.length;
    all.push(...inserted);
  }

  let sent = 0;
  let failed = 0;
  const problems: string[] = [];
  const one = async (chair: Recipient) => {
    const result = await deliver(actor, chair, input, addOn?.id ?? null, now);
    if (result.status === "failed") {
      failed += 1;
      const reason = result.error ?? "No reason was given.";
      if (!problems.includes(reason)) problems.push(reason);
    } else sent += 1;
  };
  // A few at a time: quick enough for 500, gentle on the mail service.
  for (let start = 0; start < all.length; start += 5) await Promise.all(all.slice(start, start + 5).map(one));

  await recordAudit({
    actorUserId: actor.userId,
    action: "outreach.sent",
    targetType: "outreach_message",
    metadata: { kind: input.kind, addOn: addOn?.name ?? null, sent, skipped: recipients.unsubscribed, failed, added },
  });
  return { sent, skipped: recipients.unsubscribed, failed, added, invalid: recipients.invalid, problems };
}

/** One filled-in copy to the super admin alone. Its links are examples that lead nowhere. */
export async function sendTestToSelf(actor: Viewer, input: SendInput) {
  superAdminOnly(actor);
  await addOnFor(input);
  const sample = (purpose: LinkPurpose) => linkAddress(purpose, "a-test-link-that-does-nothing");
  const fill = { firstName: firstNameOf(actor.name.includes("@") ? "" : actor.name), joinLink: sample("join"), feedbackLink: sample("feedback") };
  const result = await sendEmail({
    kind: `${EMAIL_KIND[input.kind]}_test`,
    to: actor.email,
    sender: "chairInvite",
    // A note from one chair to another, not a notice from a system.
    plain: true,
    fromName: actor.name,
    replyTo: actor.email,
    subject: `Test: ${fillPlaceholders(input.subject, fill)}`,
    text: withUnsubscribe(fillPlaceholders(input.body, fill), sample("unsubscribe"), platformPostalAddress()),
  });
  return result;
}
