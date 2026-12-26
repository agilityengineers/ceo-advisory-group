import { z } from "zod";
import { linkHost } from "@/features/add-ons/rules";
import { PLATFORM } from "@/features/platform/identity";
import type { OutreachKind, OutreachStage } from "@/server/db/schema/outreach";

/**
 * The rules of Chair outreach, kept apart from the database so they can
 * be tested on their own: where a chair stands, the wording each message
 * starts from, the words filled in for each chair, and reading a list of
 * chairs from a spreadsheet.
 */

export type { OutreachKind, OutreachStage };

export const STAGE_ORDER: readonly OutreachStage[] = ["invited", "joined", "feedback"];

export const STAGE_LABEL: Record<OutreachStage, string> = {
  invited: "Invited",
  joined: "Joined",
  feedback: "Gave feedback",
};

/** What each stage card says, as drawn. */
export const STAGE_NOTE: Record<OutreachStage, string> = {
  invited: "You sent an invitation. They have not signed in yet.",
  joined: "They signed in and are setting up or running a site.",
  feedback: "They answered your feedback questions.",
};

export const KIND_LABEL: Record<OutreachKind, string> = {
  invitation: "Invitation",
  feedback: "Feedback request",
  addon: "Add-on introduction",
};

/** The next step for a chair at each stage, and the message it opens. */
export const NEXT_STEP: Record<OutreachStage, { label: string; kind: OutreachKind }> = {
  invited: { label: "Send a reminder", kind: "invitation" },
  joined: { label: "Ask for feedback", kind: "feedback" },
  feedback: { label: "Introduce an add-on", kind: "addon" },
};

export type StageFacts = {
  /** A stage set by hand with the More button, and when. */
  override: OutreachStage | null;
  overrideAt: Date | null;
  /**
   * When they made a site through their join link. Kept for the record,
   * but it does not make them Joined: a site is made before the chair has
   * a password, and a mail filter that opens links must never move a chair
   * on. Only signing in does (memberSince).
   */
  joinedAt: Date | null;
  /** When a person with their email address first held a chair or co-chair membership. */
  memberSince: Date | null;
  /** When they last answered the feedback questions. */
  feedbackAt: Date | null;
};

/** Where a chair stands from what they did themselves, and since when. */
export function automaticStage(facts: StageFacts): { stage: OutreachStage; since: Date | null } {
  if (facts.feedbackAt) return { stage: "feedback", since: facts.feedbackAt };
  // Joined means signed in: their membership is made only when they first sign in.
  if (facts.memberSince) return { stage: "joined", since: facts.memberSince };
  return { stage: "invited", since: null };
}

/**
 * Where a chair stands, worked out when the list is read. A stage set by
 * hand holds until the chair moves on past it on their own afterwards.
 */
export function outreachStage(facts: StageFacts): OutreachStage {
  const auto = automaticStage(facts);
  if (!facts.override) return auto.stage;
  const movedOnSince =
    auto.since !== null &&
    facts.overrideAt !== null &&
    auto.since.getTime() > facts.overrideAt.getTime() &&
    STAGE_ORDER.indexOf(auto.stage) > STAGE_ORDER.indexOf(facts.override);
  return movedOnSince ? auto.stage : facts.override;
}

/** The four questions drawn on the screen, used until the super admin saves their own. */
export const DEFAULT_QUESTIONS: readonly string[] = [
  "What made you decide to try the platform?",
  "Which part have you used most?",
  "What is missing or hard to use?",
  "Would you recommend it to another chair?",
];

export const QUESTION_LIMITS = { min: 1, max: 10, length: 200 } as const;
export const ANSWER_LIMIT = 2000;

export const questionsSchema = z
  .array(z.string().trim().max(QUESTION_LIMITS.length, `Keep each question to ${QUESTION_LIMITS.length} characters or fewer.`))
  .transform((list) => list.filter((question) => question.length > 0))
  .pipe(
    z
      .array(z.string())
      .min(QUESTION_LIMITS.min, "Keep at least one question.")
      .max(QUESTION_LIMITS.max, `Ask ${QUESTION_LIMITS.max} questions or fewer.`),
  );

export const PLACEHOLDERS = {
  firstName: "[First name]",
  joinLink: "[Join link]",
  feedbackLink: "[Feedback form link]",
} as const;

export type MessageDraft = { subject: string; body: string };

/** The add-on an introduction is about, as its starting wording needs it. */
export type IntroducedAddOn = { seedKey: string | null; name: string; description: string; link: string };

/** The wording each kind of message starts from, as drawn. The signature is the super admin's name. */
export function startingMessage(kind: OutreachKind, signature: string, addOn?: IntroducedAddOn | null): MessageDraft {
  if (kind === "invitation") {
    return {
      subject: "A website platform built for chairs",
      body: [
        "Hi [First name],",
        `I'm a chair in Alpharetta, and I have built ${PLATFORM.name}, a website platform for chairs like us. You get your own site on your own domain, a page for each upcoming meeting where a guest can ask for a seat, pages for your events, and landing pages written for the industries you want to reach in your area.`,
        "It is there to make it easier for you to be seen as the market leader and industry expert where you work.",
        "I'd like you to try it and tell me what you think: [Join link]",
        signature,
      ].join("\n\n"),
    };
  }
  if (kind === "feedback") {
    return {
      subject: "How is your site working for you?",
      body: [
        "Hi [First name],",
        "You have had your site for a little while now, and I'd like to hear how it is going. What is working, what is missing, and what would you change?",
        "It takes about three minutes: [Feedback form link]",
        "Your answers shape what gets built next.",
        signature,
      ].join("\n\n"),
    };
  }
  const name = addOn?.name ?? "this add-on";
  const host = addOn ? linkHost(addOn.link) : "";
  if (addOn?.seedKey === "authority_desk") {
    return {
      subject: "Turn your coaching experience into published articles",
      body: [
        "Hi [First name],",
        "Your site and landing pages tell people who you are. Published articles show them what you know.",
        `${name} takes what you already know from coaching CEOs and turns it into search-ready articles under your name, with the editorial work done for you.`,
        `See how it works: ${host}`,
        signature,
      ].join("\n\n"),
    };
  }
  return {
    subject: `${name}: one more way to build your authority`,
    body: [
      "Hi [First name],",
      `Your site and landing pages tell people who you are. ${name} works alongside them.`,
      addOn?.description ?? "",
      host ? `See how it works: ${host}` : "",
      signature,
    ]
      .filter(Boolean)
      .join("\n\n"),
  };
}

/** "Jane" for "Jane Doe"; empty when there is no name. */
export function firstNameOf(name: string | null | undefined): string {
  return (name ?? "").trim().split(/\s+/)[0] ?? "";
}

export type FillIn = { firstName: string; joinLink?: string; feedbackLink?: string };

/** The words in brackets, filled in for one chair. A chair with no name on the list is greeted as "there". */
export function fillPlaceholders(text: string, fill: FillIn): string {
  return text
    .split(PLACEHOLDERS.firstName)
    .join(fill.firstName || "there")
    .split(PLACEHOLDERS.joinLink)
    .join(fill.joinLink ?? PLACEHOLDERS.joinLink)
    .split(PLACEHOLDERS.feedbackLink)
    .join(fill.feedbackLink ?? PLACEHOLDERS.feedbackLink);
}

/** Which links a message needs, by the words in brackets it uses. */
export function linksNeeded(draft: MessageDraft): { join: boolean; feedback: boolean } {
  const all = `${draft.subject}\n${draft.body}`;
  return { join: all.includes(PLACEHOLDERS.joinLink), feedback: all.includes(PLACEHOLDERS.feedbackLink) };
}

/**
 * Every message ends with this, as the screen promises. Once the
 * platform's postal address is set it is named here too: a message sent
 * to somebody who did not ask for it must say who sent it and where they
 * are.
 */
export function withUnsubscribe(body: string, unsubscribeLink: string, postalAddress?: string | null): string {
  const sender = postalAddress?.trim() ? `${PLATFORM.name}, ${PLATFORM.company}, ${postalAddress.trim()}\n` : "";
  return `${body.trimEnd()}\n\n--\n${sender}To get no more of these emails, unsubscribe here: ${unsubscribeLink}`;
}

/** The headers that let a mail program offer its own Unsubscribe button (RFC 8058). */
export function unsubscribeHeaders(oneClickLink: string): Record<string, string> {
  return { "List-Unsubscribe": `<${oneClickLink}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" };
}

export const SEND_LIMIT = 500;

export const emailSchema = z.email().max(254);

/** The "Chairs to invite" box: one address per line. Commas and semicolons work too. */
export function readInviteList(text: string): { emails: string[]; invalid: string[] } {
  const emails: string[] = [];
  const invalid: string[] = [];
  for (const piece of text.split(/[\n\r,;]+/)) {
    const typed = piece.trim().replace(/^<|>$/g, "").toLowerCase();
    if (!typed) continue;
    if (emailSchema.safeParse(typed).success) {
      if (!emails.includes(typed)) emails.push(typed);
    } else invalid.push(piece.trim().slice(0, 80));
  }
  return { emails, invalid };
}

export const chairSchema = z.object({
  name: z.string().trim().min(1, "Enter the chair's name.").max(120, "Keep the name to 120 characters or fewer."),
  email: z.email("Enter the chair's email address.").trim().toLowerCase().max(254),
  city: z.string().trim().max(80, "Keep the city to 80 characters or fewer.").default(""),
  state: z.string().trim().max(80, "Keep the state to 80 characters or fewer.").default(""),
});
export type ChairInput = z.infer<typeof chairSchema>;

/** "Atlanta, GA", or whichever half is known. */
export function placeText(city: string | null, state: string | null): string {
  return [city, state].map((part) => (part ?? "").trim()).filter(Boolean).join(", ");
}

export const IMPORT_LIMITS = { rows: 2000, bytes: 1024 * 1024 } as const;

/** Splits CSV text into rows of cells: quoted cells, doubled quotes, commas and line breaks inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const source = text.replace(/^﻿/, "");
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += char;
    } else if (char === '"' && cell.trim() === "") {
      quoted = true;
      cell = "";
    } else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

export type ImportedChair = { line: number; name: string; email: string; city: string; state: string };
export type SkippedLine = { line: number; reason: string };

const HEADER_NAMES: Record<string, keyof Omit<ImportedChair, "line">> = {
  name: "name",
  "full name": "name",
  chair: "name",
  "chair name": "name",
  email: "email",
  "email address": "email",
  "e-mail": "email",
  "e-mail address": "email",
  city: "city",
  town: "city",
  state: "state",
  province: "state",
};

/**
 * Reads a list of chairs: name, email, city and state, one chair a line,
 * with or without a header row. A header row may put the columns in any
 * order. Lines without a usable email address, and addresses that appear
 * twice, are skipped with the reason.
 */
export function readChairList(text: string): { chairs: ImportedChair[]; skipped: SkippedLine[]; tooMany: boolean } {
  const rows = parseCsv(text);
  const first = (rows[0] ?? []).map((cell) => cell.trim().toLowerCase());
  const hasHeader = first.some((cell) => HEADER_NAMES[cell] === "email");
  const columns: (keyof Omit<ImportedChair, "line"> | null)[] = hasHeader
    ? first.map((cell) => HEADER_NAMES[cell] ?? null)
    : ["name", "email", "city", "state"];
  const body = hasHeader ? rows.slice(1) : rows;
  const offset = hasHeader ? 2 : 1;

  const filled = body.map((cells, index) => ({ cells, line: index + offset })).filter(({ cells }) => cells.some((cell) => cell.trim() !== ""));
  if (filled.length > IMPORT_LIMITS.rows) return { chairs: [], skipped: [], tooMany: true };

  const chairs: ImportedChair[] = [];
  const skipped: SkippedLine[] = [];
  const seen = new Set<string>();
  for (const { cells, line } of filled) {
    const found: Omit<ImportedChair, "line"> = { name: "", email: "", city: "", state: "" };
    // A line with one cell is an email address on its own.
    if (!hasHeader && cells.length === 1) found.email = cells[0].trim();
    else cells.forEach((cell, index) => {
      const column = columns[index];
      if (column && !found[column]) found[column] = cell.trim();
    });
    const email = found.email.replace(/^<|>$/g, "").toLowerCase();
    if (!email) {
      skipped.push({ line, reason: "has no email address" });
      continue;
    }
    if (!emailSchema.safeParse(email).success) {
      skipped.push({ line, reason: "does not have a valid email address" });
      continue;
    }
    if (seen.has(email)) {
      skipped.push({ line, reason: "repeats an email address from an earlier line" });
      continue;
    }
    seen.add(email);
    chairs.push({
      line,
      email,
      name: found.name.slice(0, 120),
      city: found.city.slice(0, 80),
      state: found.state.slice(0, 80),
    });
  }
  return { chairs, skipped, tooMany: false };
}

/** Who a message goes to, as each kind's "Send to" offers. */
export const AUDIENCE_CHOICES: Record<OutreachKind, { value: "joined" | "feedback" | "picked"; label: string }[]> = {
  invitation: [],
  feedback: [
    { value: "joined", label: "Everyone at the Joined stage" },
    { value: "picked", label: "Chairs I pick from the list" },
  ],
  addon: [
    { value: "joined", label: "Every chair who has joined" },
    { value: "feedback", label: "Chairs who gave feedback" },
    { value: "picked", label: "Chairs I pick from the list" },
  ],
};

export const sendSchema = z
  .object({
    kind: z.enum(["invitation", "feedback", "addon"]),
    subject: z.string().trim().min(1, "Write a subject.").max(200, "Keep the subject to 200 characters or fewer."),
    body: z.string().trim().min(1, "Write the message.").max(10_000, "Keep the message to 10,000 characters or fewer."),
    invite: z.string().max(100_000, "That is too many addresses for one message.").default(""),
    to: z.enum(["joined", "feedback", "picked"]).default("picked"),
    picked: z.array(z.uuid()).max(SEND_LIMIT * 4).default([]),
    addOnId: z.uuid().nullish(),
  })
  .superRefine((input, context) => {
    if (input.kind === "feedback" && input.to === "feedback") {
      context.addIssue({ code: "custom", path: ["to"], message: "Choose who to send it to." });
    }
    if (input.kind === "addon" && !input.addOnId) {
      context.addIssue({ code: "custom", path: ["addOnId"], message: "Choose the add-on to introduce." });
    }
  });

export type SendInput = z.infer<typeof sendSchema>;
