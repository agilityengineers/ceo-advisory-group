import "server-only";
import sendgrid from "@sendgrid/mail";
import { platformDb, schema } from "@/server/db/client";
import { env, platformSenders } from "@/server/env";

/**
 * Platform email, sent through SendGrid. Each kind of message goes out
 * from its own address:
 *
 *   chairInvite  the super admin's invitations to chairs
 *   invite       every other invitation
 *   noreply      messages that need no reply
 *
 * With no SendGrid key set (a developer machine, the tests) nothing is
 * sent: the message is written to the email log and the console instead.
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
  html?: string;
};

export type SendResult = { status: "sent" | "logged" | "failed"; error?: string };

export async function sendEmail(message: OutgoingEmail): Promise<SendResult> {
  const from = platformSenders()[message.sender];
  const apiKey = env().SENDGRID_API_KEY;
  let result: SendResult;
  let providerMessageId: string | undefined;

  if (!apiKey) {
    if (env().NODE_ENV !== "test") {
      console.info(`[email not sent: no SendGrid key] ${message.kind} to ${message.to}: ${message.subject}`);
    }
    result = { status: "logged" };
  } else {
    try {
      sendgrid.setApiKey(apiKey);
      const [response] = await sendgrid.send({
        to: message.to,
        from: message.fromName ? { email: from, name: message.fromName } : from,
        replyTo: message.replyTo,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });
      providerMessageId = String(response.headers["x-message-id"] ?? "") || undefined;
      result = { status: "sent" };
    } catch (error) {
      // SendGrid's error text can be long; keep the reason, never the key.
      const reason = error instanceof Error ? error.message : "Unknown error";
      console.error(`Email failed (${message.kind}): ${reason}`);
      result = { status: "failed", error: reason.slice(0, 500) };
    }
  }

  await platformDb().insert(schema.emailLog).values({
    siteId: message.siteId ?? null,
    kind: message.kind,
    toEmail: message.to,
    fromEmail: from,
    fromName: message.fromName,
    replyTo: message.replyTo,
    subject: message.subject,
    status: result.status,
    providerMessageId,
    error: result.error,
  });
  return result;
}
