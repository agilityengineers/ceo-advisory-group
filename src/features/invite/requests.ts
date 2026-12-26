import "server-only";
import { allowPublicForm, honeypotTripped, TOO_MANY } from "@/features/leads/protect";
import { recordAudit } from "@/server/audit";
import { inviteForRenewal, issueSignUpTicket, readInvite, LINK_NOT_OPEN, logInvite, renewInviteToken, INVITE_DAYS, type TicketResult } from "@/server/invite-links";
import { logError } from "@/server/log";
import { sendEmail, sendSiteEmail } from "@/server/services/email";

/**
 * The two forms on an invitation page. Anyone holding the link can send
 * them, so they trust nothing they are sent: the invitation comes from
 * the link, and a new link only ever goes to the address the invitation
 * was sent to. Each takes the visitor's address so it can be tested
 * without a request; the server actions only read the headers.
 */

export type NewLinkState = { status: "idle" | "done" | "error"; message?: string };

export const NEW_LINK_SENT = "A new link is on its way to the email address this invitation was sent to.";
const NOT_EXPIRED = "This link still works. Open it again from your email.";
const SOMETHING_WRONG = "Something went wrong and nothing was sent. Please try again.";

/** "Set your password": the one-time sign-up ticket, made only now. */
export async function requestSignUpTicket(token: string, address: string, now: Date = new Date()): Promise<TicketResult> {
  try {
    if (!(await allowPublicForm({ siteId: null, form: "invite_ticket", address, now }))) return { ok: false, message: TOO_MANY };
    return await issueSignUpTicket(token, now);
  } catch (error) {
    logError("An invitation's sign-up ticket failed", error);
    return { ok: false, message: "We could not finish setting up your sign-in. Please try again in a moment." };
  }
}

/** "Send me a new link", on a link that has run out. */
export async function requestNewLink(token: string, address: string, formData: FormData, now: Date = new Date()): Promise<NewLinkState> {
  try {
    if (honeypotTripped(formData)) return { status: "done", message: NEW_LINK_SENT };
    if (!(await allowPublicForm({ siteId: null, form: "invite_new_link", address, now }))) return { status: "error", message: TOO_MANY };
    const invite = await inviteForRenewal(token, now);
    if (typeof invite === "string") {
      logInvite("failed", null, `new link asked for on a link that is ${invite === "gone" ? "unknown" : "not expired"}`);
      return { status: "error", message: invite === "gone" ? LINK_NOT_OPEN : NOT_EXPIRED };
    }
    const link = await renewInviteToken(invite.id, now);
    const text = [
      "Hello,",
      "",
      `Here is a new link to accept your invitation to ${invite.siteName}. Use it to set your password and sign in:`,
      link,
      "",
      `The link works for ${INVITE_DAYS} days.`,
    ].join("\n");
    const subject = `Your new link for ${invite.siteName}`;
    // A chair's own invitation comes from the platform; everyone else's in the chair's name.
    const sent =
      invite.role === "chair"
        ? await sendEmail({ siteId: invite.siteId, kind: "invitation_new_link", to: invite.email, sender: "invite", subject, text, button: "Set your password" })
        : await sendSiteEmail({ siteId: invite.siteId, kind: "invitation_new_link", to: invite.email, sender: "invite", subject, text, button: "Set your password" });
    if (sent.status === "failed") {
      logInvite("failed", invite.id, "new link email not sent");
      return { status: "error", message: SOMETHING_WRONG };
    }
    logInvite("resent", invite.id, invite.role);
    await recordAudit({ siteId: invite.siteId, action: "invitation.new_link", targetType: "invitation", targetId: invite.id, metadata: { role: invite.role } });
    return { status: "done", message: NEW_LINK_SENT };
  } catch (error) {
    logError("A new invitation link failed", error);
    return { status: "error", message: SOMETHING_WRONG };
  }
}

/**
 * Clerk refused the sign-up after the ticket was made: records its error
 * code against the invitation, so the log shows where it broke. Only a
 * short code from Clerk's own list is kept; anything else is "other".
 */
export async function noteSignUpFailure(token: string, code: string, address: string, now: Date = new Date()): Promise<void> {
  try {
    if (!(await allowPublicForm({ siteId: null, form: "invite_signup_failed", address, now }))) return;
    const invite = await readInvite(token, now);
    const safe = /^[a-z0-9_]{1,60}$/.test(code) ? code : "other";
    logInvite("failed", invite.state === "gone" ? null : invite.id, `Clerk refused the sign-up, ${safe}`);
  } catch (error) {
    logError("Noting a failed sign-up failed", error);
  }
}
