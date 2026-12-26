import "server-only";
import { publicOrigin } from "@/features/front-page/metadata";
import { formatTimeRange } from "@/features/time/zones";
import { appOrigin } from "@/server/invitations";
import { sendEmail, sendSiteEmail } from "@/server/services/email";
import { datesLine, eventPath, SIGNUP_STATUS_LABEL, type EventDoc, type SignupStatus } from "./rules";
import { coHostEmails } from "./store";
import { logError } from "@/server/log";

/**
 * The emails an event sends: to the person who signed up, in the chair's
 * name (`sendSiteEmail`), and to co-hosts from other groups, from the
 * platform's no-reply address. The site's own team hears through
 * `notifyNewLead`, like every other request.
 */

type Site = { id: string; slug: string; name: string; timeZone: string };

const SUBJECT: Record<SignupStatus, string> = {
  confirmed: "You are registered",
  requested: "Request received",
  waitlist: "You are on the waitlist",
  declined: "About your request",
  cancelled: "Your seat is cancelled",
};

function opening(status: SignupStatus, event: string, decided: boolean): string {
  switch (status) {
    case "confirmed":
      return decided ? `Good news: your seat at ${event} is confirmed.` : `You are registered for ${event}.`;
    case "requested":
      return `We have your request for a seat at ${event}. Your host will review your request and confirm your seat by email.`;
    case "waitlist":
      return `${event} is full, so you are on the waitlist. We will email you if a seat opens up.`;
    case "declined":
      return `Thank you for your interest in ${event}. We are not able to offer you a seat this time.`;
    case "cancelled":
      return `Your seat at ${event} has been cancelled. If you think this is a mistake, reply to this email.`;
  }
}

/**
 * Tells the person where they stand: registered, request received, on the
 * waitlist, and later confirmed, declined or cancelled. Never throws: the
 * sign-up is already kept, and a failed email is in the email log.
 */
export async function emailAttendee(input: { site: Site; to: string; name: string; status: SignupStatus; doc: EventDoc; slug: string; decided?: boolean }): Promise<void> {
  try {
    const { site, doc } = input;
    const eventName = doc.name || "the event";
    const seated = input.status === "confirmed";
    const time = formatTimeRange(doc.startDate, doc.startTime, doc.endTime, site.timeZone);
    const lines = [
      `Hello ${input.name},`,
      "",
      opening(input.status, eventName, Boolean(input.decided)),
      "",
      ...(seated || input.status === "requested" || input.status === "waitlist"
        ? [`Event: ${eventName}`, `Dates: ${datesLine(doc)}`, time ? `Time: ${time}` : "", `Location: ${doc.where}`, "", `${await publicOrigin(site)}${eventPath(input.slug)}`]
        : []),
    ].filter((line, index, all) => line !== "" || (index > 0 && all[index - 1] !== ""));
    await sendSiteEmail({
      siteId: site.id,
      kind: `event.signup_${input.status}`,
      to: input.to,
      sender: "noreply",
      subject: `${input.decided && input.status === "confirmed" ? "Your seat is confirmed" : SUBJECT[input.status]}: ${eventName}`,
      button: "See the event",
      text: lines.join("\n"),
    });
  } catch (error) {
    logError("The sign-up email could not be sent", error);
  }
}

/** Tells the co-hosts from other groups about a new sign-up, with a link to the event's sign-ups. */
export async function notifyCoHosts(input: {
  site: Site;
  eventId: string;
  eventName: string;
  person: { name: string; email: string; phone: string; company: string; title: string; attendeeType: string; groupName: string };
  status: SignupStatus;
}): Promise<string[]> {
  try {
    const recipients = await coHostEmails(input.site.id, input.eventId);
    const { person } = input;
    const text = [
      `${person.name} signed up for ${input.eventName}.`,
      "",
      `Name: ${person.name}`,
      `Email: ${person.email}`,
      person.phone ? `Mobile phone: ${person.phone}` : "",
      person.company ? `Company: ${person.company}` : "",
      person.title ? `Title: ${person.title}` : "",
      person.attendeeType ? `I am a: ${person.attendeeType}` : "",
      person.groupName ? `Group or chair: ${person.groupName}` : "",
      `Status: ${SIGNUP_STATUS_LABEL[input.status]}`,
      "",
      "See the sign-ups for this event:",
      `${appOrigin()}/co-host/${input.site.slug}/${input.eventId}/sign-ups`,
    ]
      .filter((line, index, all) => line !== "" || (index > 0 && all[index - 1] !== ""))
      .join("\n");
    for (const to of recipients) {
      await sendEmail({
        siteId: input.site.id,
        kind: "event.signup_cohost",
        to,
        sender: "noreply",
        fromName: input.site.name,
        replyTo: person.email,
        subject: `New event sign-up: ${person.name}`,
        button: "See the sign-ups",
        text,
      });
    }
    return recipients;
  } catch (error) {
    logError("The co-host email could not be sent", error);
    return [];
  }
}

/** The invitation to co-host one event, sent in the host chair's name. */
export async function emailCoHostInvitation(input: { site: Site; to: string; inviter: string; eventName: string; link: string }): Promise<void> {
  await sendSiteEmail({
    siteId: input.site.id,
    kind: "event.cohost_invitation",
    to: input.to,
    sender: "invite",
    subject: `${input.inviter} invited you to co-host ${input.eventName}`,
    button: "Accept the invitation",
    text: [
      "Hello,",
      "",
      `${input.inviter} invited you to co-host ${input.eventName} with ${input.site.name}.`,
      "",
      "As a co-host you can edit the event page, see its sign-ups and get an email when someone signs up. You see this one event and nothing else of the site.",
      "",
      "Accept the invitation here:",
      input.link,
      "",
      "If you were not expecting this, you can ignore this email.",
    ].join("\n"),
  });
}
