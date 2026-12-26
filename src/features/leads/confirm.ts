import "server-only";
import { logError } from "@/server/log";
import { sendSiteEmail } from "@/server/services/email";

/**
 * The email that tells a visitor their request arrived.
 *
 * It goes in the chair's name (`sendSiteEmail`), under the site's name,
 * and a reply reaches the chair. It says what was asked, who will be in
 * touch, and nothing else:
 *
 * - A meeting's date is always said; its place never is. The page it
 *   links to shows what the chair chose to show.
 * - Nothing the person typed is sent back to them, apart from their first
 *   name: a form anyone can send must not become a way to send a
 *   stranger somebody else's words.
 *
 * Never throws: the person is already on the board and the team has been
 * told. A failed email is kept in the email log.
 */

export type RequestConfirmation = {
  site: { id: string; name: string };
  to: string;
  /** The name they gave. Only its first word is used, and only when it reads as a name. */
  name: string;
  /** The chairs who answer, by name. Empty where nobody is named, as on the platform's own site. */
  chairs?: string[];
} & (
  | {
      what: "seat";
      /** The meeting as its page names it, with its date: "Leading through change, Thursday, March 12, 2026". */
      meeting?: string | null;
      /** The meeting's own page. */
      pageUrl?: string | null;
    }
  | {
      what: "call";
      /** The chair's booking page, for somebody who has not chosen a time yet. */
      bookingUrl?: string | null;
    }
  | {
      what: "introduction";
      /** The advisor they asked for, when they named one. */
      advisorName?: string | null;
    }
);

const SUBJECT: Record<RequestConfirmation["what"], string> = {
  seat: "We have your request for a guest seat",
  call: "We have your request for a CEO interview",
  introduction: "We have your introduction request",
};

const KIND: Record<RequestConfirmation["what"], string> = {
  seat: "request.confirmation_seat",
  call: "request.confirmation_call",
  introduction: "request.confirmation_introduction",
};

/**
 * "Gia" for "Gia Guest". Empty unless the first word reads as a name:
 * letters, with an apostrophe or a hyphen inside, and no longer than a
 * name is. Anything else (an address, a sentence) is not greeted by name.
 */
export function greetingName(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? "";
  return /^\p{L}[\p{L}\p{M}'’-]{0,39}$/u.test(first) ? first : "";
}

function andNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** The message, as plain text. Apart from the first name, every word comes from the site. */
export function confirmationText(notice: RequestConfirmation): { subject: string; text: string; button?: string } {
  const first = greetingName(notice.name);
  const chairs = (notice.chairs ?? []).map((name) => name.trim()).filter(Boolean);
  const who = chairs.length > 0 ? andNames(chairs) : `Someone from ${notice.site.name}`;
  const lines: string[] = [first ? `Hello ${first},` : "Hello,", ""];
  let button: string | undefined;

  if (notice.what === "seat") {
    lines.push(notice.meeting ? `Thank you for asking for a guest seat at ${notice.meeting}.` : "Thank you for asking for a guest seat.", "");
    lines.push(`${who} will be in touch to confirm your seat.`);
    if (notice.pageUrl) {
      lines.push("", "The meeting's page:", notice.pageUrl);
      button = "See the meeting";
    }
  } else if (notice.what === "call") {
    lines.push("Thank you for asking about a CEO interview.", "");
    lines.push(`${who} will be in touch to set up a 15-minute call.`);
    if (notice.bookingUrl) {
      lines.push("", "If you have not chosen a time yet, you can choose one here:", notice.bookingUrl);
      button = "Choose a time";
    }
  } else {
    const advisor = notice.advisorName?.trim();
    lines.push(advisor ? `Thank you for asking for an introduction to ${advisor}.` : "Thank you for asking for an introduction to a Trusted Advisor.", "");
    lines.push("You will hear back by email.");
  }

  lines.push("", "If you have a question in the meantime, reply to this email.");
  return { subject: SUBJECT[notice.what], text: lines.join("\n"), button };
}

/** Sends it. True when the message went (or was logged, where nothing is really sent). */
export async function confirmRequest(notice: RequestConfirmation): Promise<boolean> {
  try {
    const message = confirmationText(notice);
    const sent = await sendSiteEmail({ siteId: notice.site.id, kind: KIND[notice.what], to: notice.to, sender: "noreply", ...message });
    return sent.status !== "failed";
  } catch (error) {
    logError("The confirmation email could not be sent", error);
    return false;
  }
}
