import { ARRIVAL_HEADING, KINDS, type Kind } from "@/features/leads/rules";
import { PLATFORM } from "@/features/platform/identity";

/**
 * The rules of Slack alerts: which arrivals can be posted, and what a
 * post says.
 *
 * A Slack channel is often shared more widely than an inbox, so a post
 * carries only the person's name, their company, the page they came
 * from, the group and a link to their card. Never a phone number, an
 * email address or anything they wrote in a message box.
 *
 * No server imports here on purpose: the board screen, the profile screen
 * and the tests all read it.
 */

/** "Also post to Slack", in the order drawn beside "Email when someone new arrives". */
export const SLACK_KINDS: { kind: Kind; label: string }[] = [
  { kind: "guest", label: "Guest requests" },
  { kind: "lead", label: "CEO interview requests" },
  { kind: "event", label: "Event sign-ups" },
  { kind: "introduction", label: "Introduction requests" },
];

export function isKind(value: string): value is Kind {
  return (KINDS as readonly string[]).includes(value);
}

/** The kinds as stored, cleaned and in the board's order. */
export function cleanKinds(values: readonly string[]): Kind[] {
  return KINDS.filter((kind) => values.includes(kind));
}

/** What one post says about one new person. Nothing private: see above. */
export type SlackArrival = {
  kind: Kind;
  name: string;
  company: string;
  /** The form called the company a firm (a Trusted Advisor guest): the post does too. */
  firm?: boolean;
  /** "Group meeting page · Leadership in a downturn, Tuesday, January 19, 2027". */
  cameFrom: string;
  /** The program, by its short name: "Chief Executive". Empty when there is none. */
  group: string;
  /** The person's card on the board. */
  link: string;
  siteName: string;
};

export type SlackMessage = { text: string; blocks: unknown[] };

/**
 * Slack reads &, < and > as its own marks, so text from outside has them
 * written out. Mentions and links are only made from <...>, so with those
 * marks written out a visitor cannot @mention a channel or hide a link.
 */
export function slackEscape(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\s+/g, " ").trim();
}

/** A field of the post: its label in bold and the visitor's words exactly as they are, never parsed. */
const field = (label: string, value: string) => ({ type: "mrkdwn", text: `*${label}*\n${slackEscape(value)}`, verbatim: true });

export function slackArrivalMessage(arrival: SlackArrival): SlackMessage {
  const heading = `${ARRIVAL_HEADING[arrival.kind]}: ${arrival.name.replace(/\s+/g, " ").trim()}`;
  const lines: [string, string][] = [
    ["Name", arrival.name],
    [arrival.firm ? "Firm" : "Company", arrival.company],
    ["Came from", arrival.cameFrom],
    ["Group", arrival.group],
  ].filter((line): line is [string, string] => Boolean(line[1].trim()));
  const linkText = "Open their card on Guests & leads";
  const text = [
    `*${slackEscape(heading)}*`,
    ...lines.map(([label, value]) => `${label}: ${slackEscape(value)}`),
    `<${arrival.link}|${slackEscape(linkText)}>`,
  ].join("\n");
  return {
    text,
    blocks: [
      { type: "header", text: { type: "plain_text", text: heading.slice(0, 150), emoji: false } },
      { type: "section", fields: lines.map(([label, value]) => field(label, value)) },
      {
        type: "section",
        text: { type: "mrkdwn", text: `<${arrival.link}|${slackEscape(linkText)}> on ${slackEscape(arrival.siteName)}'s board`, verbatim: true },
      },
    ],
  };
}

const plain = (text: string): SlackMessage => ({ text: slackEscape(text), blocks: [] });

/** Posted when a channel is connected: the test the connection must pass before it is kept. */
export function slackHelloMessage(siteName: string): SlackMessage {
  return plain(`${PLATFORM.name} is connected to this channel. New people on ${siteName}'s Guests & leads board will be posted here.`);
}

/** "Send a test message". */
export function slackTestMessage(siteName: string): SlackMessage {
  return plain(`This is a test message from ${PLATFORM.name}. New people on ${siteName}'s Guests & leads board are posted here.`);
}

/**
 * How Connect Slack ended, as it travels back to Profile & integrations:
 * "connected", "expired", "oauth.<Slack's code>" or "post.<Slack's code>".
 */
export const SLACK_OUTCOME = /^(connected|expired|(oauth|post)\.[a-z_]{1,40})$/;
