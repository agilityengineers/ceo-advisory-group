import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { allowPublicForm, honeypotTripped, TOO_MANY } from "@/features/leads/protect";
import { recordAudit } from "@/server/audit";
import { ChairSiteError, createChairSite } from "@/server/chair-sites";
import { platformDb, schema } from "@/server/db/client";
import { allowPlatformForm } from "@/server/platform-forms";
import { logInvite } from "@/server/invite-links";
import { sendEmail } from "@/server/services/email";
import { starterAddress } from "@/server/tenancy/sites";
import { ANSWER_LIMIT, QUESTION_LIMITS } from "./rules";
import { findLink, markUnsubscribed } from "./store";
import { logError } from "@/server/log";

/**
 * The three links in an outreach message, as the chair uses them. Anyone
 * holding a link can send these forms, so they trust nothing they are
 * sent: the chair comes from the link, never from a field, and every value
 * is checked here. Each takes the visitor's address so it can be tested
 * without a request; the server actions only read the headers.
 */

export const LINK_GONE = "This link does not work any more. Ask the person who sent it to you for a new one.";
export const JOIN_USED = "This link has already been used to make a site. Sign in to carry on.";
const SOMETHING_WRONG = "Something went wrong and nothing was saved. Please try again.";

export type JoinState = {
  status: "idle" | "error" | "done";
  message?: string;
  errors?: Record<string, string>;
  values?: Record<string, string>;
};

const joinSchema = z.object({
  firstName: z.string().trim().min(1, "Enter your first name.").max(60, "Keep your first name to 60 characters or fewer."),
  lastName: z.string().trim().min(1, "Enter your last name.").max(60, "Keep your last name to 60 characters or fewer."),
  siteName: z.string().trim().min(2, "Enter a name for your site.").max(80, "Keep the site name to 80 characters or fewer."),
  slug: z.string().trim().toLowerCase().max(80),
});

function fieldErrors(error: z.ZodError): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) errors[String(issue.path[0])] ??= issue.message;
  return errors;
}

/** What the join page shows for a link: the form, or why it no longer works. */
export async function joinLinkState(token: string, now: Date = new Date()): Promise<"open" | "used" | "gone"> {
  const found = await findLink("join", token, now);
  if (!found) return "gone";
  if (found.token.usedAt || found.chair.joinedSiteId) return "used";
  return "open";
}

/**
 * A chair's join form: makes their site exactly as the super admin's
 * "Add a chair site" does, makes them its chair, and sends them on to
 * set their password. One link makes one site.
 */
export async function submitJoin(
  token: string,
  address: string,
  formData: FormData,
  now: Date = new Date(),
): Promise<{ state: JoinState; handOff: string | null }> {
  const typed = (name: string) => {
    const value = formData.get(name);
    return typeof value === "string" ? value.slice(0, 400) : "";
  };
  const values = { firstName: typed("firstName"), lastName: typed("lastName"), siteName: typed("siteName"), slug: typed("slug") };
  const refused = (message: string, errors?: Record<string, string>) => ({ state: { status: "error" as const, message, errors, values }, handOff: null });

  try {
    const found = await findLink("join", token, now);
    if (!found) return refused(LINK_GONE);
    if (found.token.usedAt || found.chair.joinedSiteId) return refused(JOIN_USED);
    // A robot gets an answer that tells it nothing.
    if (honeypotTripped(formData)) return { state: { status: "done" }, handOff: null };

    const parsed = joinSchema.safeParse(values);
    if (!parsed.success) return refused("Your site was not made yet. Check the fields marked below.", fieldErrors(parsed.error));
    if (!(await allowPublicForm({ siteId: null, form: "outreach_join", address, now }))) return refused(TOO_MANY);
    const input = parsed.data;
    const chairName = `${input.firstName} ${input.lastName}`;

    let made;
    try {
      made = await createChairSite({
        siteName: input.siteName,
        slug: input.slug,
        chairName,
        chairEmail: found.chair.email,
        createdByUserId: found.token.sentByUserId,
        profile: { firstName: input.firstName, lastName: input.lastName },
        auditMetadata: { through: "chair_outreach" },
        alsoInTransaction: async (tx, site) => {
          // Two tabs sending the same link at once: only one makes a site.
          const used = await tx
            .update(schema.outreachTokens)
            .set({ usedAt: now })
            .where(and(eq(schema.outreachTokens.id, found.token.id), isNull(schema.outreachTokens.usedAt)))
            .returning({ id: schema.outreachTokens.id });
          const joined = await tx
            .update(schema.outreachChairs)
            .set({ joinedSiteId: site.id, joinedAt: now, name: found.chair.name ?? chairName, updatedAt: now })
            .where(and(eq(schema.outreachChairs.id, found.chair.id), isNull(schema.outreachChairs.joinedSiteId)))
            .returning({ id: schema.outreachChairs.id });
          if (!used[0] || !joined[0]) throw new ChairSiteError(JOIN_USED);
        },
      });
    } catch (error) {
      if (error instanceof ChairSiteError) return error.field ? refused("Your site was not made yet. Check the fields marked below.", { [error.field]: error.message }) : refused(error.message);
      throw error;
    }

    const sender = found.token.sentByUserId
      ? (await platformDb().select().from(schema.users).where(eq(schema.users.id, found.token.sentByUserId)).limit(1))[0]
      : undefined;
    const senderName = sender ? [sender.firstName, sender.lastName].filter(Boolean).join(" ").trim() : "";
    const siteAddress = starterAddress(made.site.slug);
    const sent = await sendEmail({
      siteId: made.site.id,
      kind: "chair_invitation",
      to: found.chair.email,
      sender: "chairInvite",
      fromName: senderName || undefined,
      replyTo: sender?.email,
      subject: "Your chair site is ready to set up",
      button: "Set your password",
      text: [
        `Hi ${input.firstName},`,
        "",
        `Your site is ready: ${made.site.name}.`,
        // A free account has one page, on the main domain, once the chair has filled it in: nothing is live at its name yet.
        ...(made.site.accountLevel === "free" ? [] : [`It is live at ${siteAddress} and you can connect your own domain later.`]),
        "",
        "If you have not set your password yet, use this link to set it and sign in:",
        made.acceptUrl,
        "",
        "The link works for 30 days.",
        ...(senderName ? ["", senderName] : []),
      ].join("\n"),
    });
    logInvite(sent.status === "failed" ? "failed" : "sent", made.invitationId, sent.status === "failed" ? "email not sent" : "chair, join link");
    return { state: { status: "done" }, handOff: made.acceptUrl };
  } catch (error) {
    logError("A join form failed", error);
    return refused(SOMETHING_WRONG);
  }
}

export type FeedbackState = {
  status: "idle" | "error" | "done";
  message?: string;
  values?: string[];
};

/** The feedback form: the latest answers replace any earlier ones, and the chair moves to Gave feedback. */
export async function submitFeedback(token: string, address: string, formData: FormData, now: Date = new Date()): Promise<FeedbackState> {
  const questions = formData
    .getAll("question")
    .map((value) => (typeof value === "string" ? value.trim().slice(0, QUESTION_LIMITS.length) : ""))
    .slice(0, QUESTION_LIMITS.max);
  const answers = formData
    .getAll("answer")
    .map((value) => (typeof value === "string" ? value.trim() : ""))
    .slice(0, QUESTION_LIMITS.max);
  const refused = (message: string): FeedbackState => ({ status: "error", message, values: answers.map((a) => a.slice(0, ANSWER_LIMIT)) });

  try {
    const found = await findLink("feedback", token, now);
    if (!found) return refused(LINK_GONE);
    if (honeypotTripped(formData)) return { status: "done" };
    if (answers.some((answer) => answer.length > ANSWER_LIMIT)) return refused(`Keep each answer to ${ANSWER_LIMIT.toLocaleString("en-US")} characters or fewer.`);
    const pairs = questions
      .map((question, index) => ({ question, answer: answers[index] ?? "" }))
      .filter((pair) => pair.question.length > 0);
    if (!pairs.some((pair) => pair.answer.length > 0)) return refused("Answer at least one question before you send.");
    if (!(await allowPublicForm({ siteId: null, form: "outreach_feedback", address, now }))) return refused(TOO_MANY);

    await platformDb()
      .update(schema.outreachChairs)
      .set({ feedback: pairs, feedbackAt: now, updatedAt: now })
      .where(eq(schema.outreachChairs.id, found.chair.id));
    await recordAudit({
      action: "outreach.feedback_received",
      targetType: "outreach_chair",
      targetId: found.chair.id,
      metadata: { answered: pairs.filter((pair) => pair.answer).length },
    });
    return { status: "done" };
  } catch (error) {
    logError("A feedback form failed", error);
    return refused(SOMETHING_WRONG);
  }
}

/** Unsubscribe, from the page's button or a mail program's own button. True when the link worked. */
/**
 * Unsubscribes the chair a link belongs to. One address may try only so
 * many links in a while. A mail program's own button (one-click) posts from
 * the mail service's servers, which many readers share, so it gets more.
 */
export async function unsubscribeByLink(token: string, from: { address: string; oneClick?: boolean }, now: Date = new Date()): Promise<"done" | "gone" | "busy"> {
  const allowed = from.oneClick
    ? await allowPlatformForm({ form: "outreach_unsubscribe_one_click", address: from.address, max: 100, windowMinutes: 10, now })
    : await allowPublicForm({ siteId: null, form: "outreach_unsubscribe", address: from.address, now });
  if (!allowed) return "busy";
  const found = await findLink("unsubscribe", token, now);
  if (!found) return "gone";
  if (!found.chair.unsubscribedAt) await markUnsubscribed(found.chair.id, { actorUserId: null, how: "from their email" }, now);
  return "done";
}
