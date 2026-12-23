import { z } from "zod";
import { slackEscape, type SlackMessage } from "@/features/slack/rules";
import { USUAL_THANK_YOU, type RequestAnswer } from "./invitation";
import { words } from "./settings";

/**
 * Somebody who asked for an invitation: where they stand, how their
 * answers read, and what the email and the Slack alert about them say. No
 * server imports here, so the super admin's screen and the tests can use it.
 */

export const REQUEST_STAGES = ["new", "invited", "joined", "not_now"] as const;
export type RequestStage = (typeof REQUEST_STAGES)[number];
export const STAGE_LABEL: Record<RequestStage, string> = { new: "New", invited: "Invited", joined: "Joined", not_now: "Not now" };
/** What each stage card says, as drawn. */
export const STAGE_NOTE: Record<RequestStage, string> = {
  new: "They asked for an invitation. You have not answered yet.",
  invited: "You sent the invitation. They have not signed in yet.",
  joined: "They signed in and are setting up or running a site.",
  not_now: "You chose not to invite them for now.",
};

export type RequestFacts = {
  askedAt: Date;
  /** When the invitation was last sent, from here or from Chair outreach. */
  invitedAt: Date | null;
  notNowAt: Date | null;
  /** When a person with their email address first held a chair or co-chair membership. */
  memberSince: Date | null;
};

/**
 * Where a request stands, and since when. Signing in settles it, whatever
 * was chosen here; between inviting and Not now, the later one counts.
 */
export function requestStage(facts: RequestFacts): { stage: RequestStage; since: Date } {
  const { askedAt, invitedAt, notNowAt, memberSince } = facts;
  if (memberSince) return { stage: "joined", since: memberSince };
  if (notNowAt && (!invitedAt || notNowAt >= invitedAt)) return { stage: "not_now", since: notNowAt };
  if (invitedAt) return { stage: "invited", since: invitedAt };
  return { stage: "new", since: askedAt };
}

/** "Asked [date]", as drawn. */
export const SINCE_LABEL: Record<RequestStage, string> = { new: "Asked", invited: "Sent", joined: "Signed in", not_now: "Set aside" };

/* ---------- their answers ---------- */

/** "Inside group, Other: a family council". */
export function answerText(answer: RequestAnswer): string {
  return answer.answers.map((one) => (answer.other && one === "Other" ? `Other: ${answer.other}` : one)).join(", ");
}

export const answerFor = (answers: RequestAnswer[], purpose: RequestAnswer["purpose"]) => {
  const found = answers.find((one) => one.purpose === purpose);
  return found ? answerText(found) : "";
};

const SHORT = 120;
/** "Their answers" in the list, as drawn: the group types, then each question by its short name, then their area. The domain has a place of its own. */
export function answerLines(answers: RequestAnswer[]): string[] {
  const short = (text: string) => (text.length > SHORT ? `${text.slice(0, SHORT).trimEnd()}...` : text);
  return [
    answerFor(answers, "group_types"),
    ...answers.filter((one) => one.purpose === null).map((one) => `${(one.shortLabel || one.question).replace(/[?:\s]+$/, "")}: ${short(answerText(one).replace(/\s+/g, " "))}`),
    answerFor(answers, "area"),
  ].filter(Boolean);
}

/** "Macon, GA" as the city and the state Chair outreach keeps. */
export function placeParts(area: string): { city: string | null; state: string | null } {
  const at = area.lastIndexOf(",");
  const [city, state] = at < 0 ? [area, ""] : [area.slice(0, at), area.slice(at + 1)];
  return { city: city.trim().slice(0, 80) || null, state: state.trim().slice(0, 80) || null };
}

/* ---------- When a request arrives ---------- */

export type NewRequest = { name: string; company: string; email: string; phone: string; answers: RequestAnswer[]; arrivedOn: string };

/** "Email me". It goes to the super admin alone, so it holds everything the person wrote. */
export function requestEmail(request: NewRequest, dashboard: string, link: string): { subject: string; text: string } {
  return {
    subject: `Invitation request: ${request.name}`,
    text: [
      `${request.name} asked for an invitation to ${dashboard}.`,
      "",
      `Name: ${request.name}`,
      `Company: ${request.company}`,
      `Email: ${request.email}`,
      `Phone: ${request.phone}`,
      ...request.answers.map((one) => `${one.question} ${answerText(one)}`),
      `Came from: ${request.arrivedOn}`,
      "",
      "Nothing has been sent to them. To invite them, open Requests:",
      link,
    ].join("\n"),
  };
}

/**
 * "Slack alert". A channel is often shared more widely than an inbox, so it
 * says who, their company and where they came from: never a phone number, an
 * email address or anything they wrote in a box of their own.
 */
export function requestSlackMessage(request: Pick<NewRequest, "name" | "company" | "arrivedOn">, dashboard: string, link: string): SlackMessage {
  const heading = `Invitation request: ${request.name.replace(/\s+/g, " ").trim()}`;
  const lines: [string, string][] = [
    ["Name", request.name],
    ["Company", request.company],
    ["Came from", `${dashboard}, ${request.arrivedOn}`],
  ];
  const open = `<${link}|Open Requests>`;
  return {
    text: [`*${slackEscape(heading)}*`, ...lines.map(([label, value]) => `${label}: ${slackEscape(value)}`), open].join("\n"),
    blocks: [
      { type: "header", text: { type: "plain_text", text: heading.slice(0, 150), emoji: false } },
      { type: "section", fields: lines.map(([label, value]) => ({ type: "mrkdwn", text: `*${label}*\n${slackEscape(value)}`, verbatim: true })) },
      { type: "section", text: { type: "mrkdwn", text: open, verbatim: true } },
    ],
  };
}

export const THANK_YOU_MAX = 300;
/** Empty goes back to the usual words. */
export const thankYouSchema = words(THANK_YOU_MAX).transform((text) => (text === USUAL_THANK_YOU ? "" : text));

/* ---------- the invitation ---------- */

/**
 * The invitation to somebody who asked. Its own wording, not Chair
 * outreach's: they asked, so it thanks them, and like the page they asked
 * on it never names Vistage. The unsubscribe line is added when it is sent.
 */
export function invitationMessage(dashboard: string, signature: string): { subject: string; body: string } {
  return {
    subject: `Your invitation to ${dashboard}`,
    body: [
      "Hi [First name],",
      `Thank you for asking for an invitation to ${dashboard}. Here it is.`,
      "This link is yours alone, and works for 60 days. Use it to make your site: [Join link]",
      "It asks for the name and address of your site. Then you choose a password, and a short guide takes you through the rest.",
      "If you have a question, reply to this email.",
      signature,
    ].join("\n\n"),
  };
}

export const requestChangeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("invite"), id: z.uuid() }),
  z.object({ kind: z.literal("notNow"), id: z.uuid(), on: z.boolean() }),
  z.object({ kind: z.literal("remove"), id: z.uuid() }),
  z.object({ kind: z.literal("notice"), what: z.enum(["email", "slack"]), on: z.boolean() }),
  z.object({ kind: z.literal("thankYou"), text: z.string().max(5000) }),
  z.object({ kind: z.literal("connectSlack"), address: z.string().max(500) }),
  z.object({ kind: z.literal("testSlack") }),
  z.object({ kind: z.literal("disconnectSlack") }),
]);
export type RequestChange = z.infer<typeof requestChangeSchema>;
