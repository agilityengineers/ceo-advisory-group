import { z } from "zod";

/**
 * The rules of the Guests & leads board: the kinds of people on it, where
 * they came from, the stages a site starts with, and when a person in the
 * "not a fit" stage leaves the board.
 *
 * No server imports here on purpose: the board screen, the public forms
 * and the tests all read it.
 */

export const KINDS = ["guest", "lead", "event", "introduction"] as const;
export type Kind = (typeof KINDS)[number];

/** As written on a card. */
export const KIND_LABEL: Record<Kind, string> = {
  guest: "Guest",
  lead: "Lead",
  event: "Event",
  introduction: "Introduction",
};

export const SOURCES = ["meeting", "landing", "speaker", "event", "advisors", "chair", "front", "manual"] as const;
export type Source = (typeof SOURCES)[number];

/** The start of the line on a card that says where a person came from. */
export const SOURCE_LABEL: Record<Source, string> = {
  meeting: "Group meeting page",
  landing: "Landing page",
  speaker: "Speaker page",
  event: "Event page",
  advisors: "Trusted Advisors page",
  chair: "Chair page",
  front: "Front page",
  manual: "Added by hand",
};

/** The "Came from" filter, in the order drawn. */
export const SOURCE_FILTERS: { value: Source; label: string }[] = [
  { value: "meeting", label: "Group meeting pages" },
  { value: "landing", label: "Landing pages" },
  { value: "speaker", label: "Speaker pages" },
  { value: "event", label: "Event pages" },
  { value: "advisors", label: "Trusted Advisors page" },
  { value: "chair", label: "Chair page" },
  { value: "front", label: "Front page" },
];

/** "Group meeting page · Chief Executive", or just "Front page". */
export function sourceLabel(source: Source, detail?: string | null): string {
  const extra = (detail ?? "").replace(/\s+/g, " ").trim();
  return extra ? `${SOURCE_LABEL[source]} · ${extra}` : SOURCE_LABEL[source];
}

/** The eight stages every site's board starts with. The last is the "not a fit" stage. */
export const DEFAULT_STAGES = [
  "New request",
  "Initial call",
  "Information exchange",
  "Invited to a meeting",
  "Selection interview",
  "Signed member",
  "Holding pattern",
  "Not a fit",
] as const;

/**
 * The stages the platform's own board starts with. Nobody who asks there
 * has a chair: the super admin gets in touch, then introduces the person
 * to a chair or takes their details to Vistage's own site. Like any
 * site's stages they can be renamed, reordered, added to or removed. The
 * last is the "not a fit" stage.
 */
export const MAIN_SITE_STAGES = ["New request", "Contacted", "Introduced to a chair", "Submitted to Vistage", "Not a fit"] as const;

export const DEFAULT_NOT_A_FIT_DAYS = 14;
export const MAX_NOT_A_FIT_DAYS = 365;
export const MAX_STAGES = 16;
export const STAGE_NAME_MAX = 40;

/** The ranges a form offers, as drawn on the group meeting page. */
export const EMPLOYEE_RANGES = ["1 to 10", "11 to 50", "51 to 200", "201 to 500", "Over 500"] as const;
export const REVENUE_RANGES = ["Under $1M", "$1M to $4M", "$5M to $20M", "Over $20M"] as const;

const DAY_MS = 24 * 60 * 60 * 1000;

/** When a person placed in the "not a fit" stage at `enteredAt` leaves the board. */
export function leavesBoardAt(enteredAt: Date, days: number): Date {
  return new Date(enteredAt.getTime() + days * DAY_MS);
}

/** True once a person in the "not a fit" stage has been there for the set number of days. */
export function hasLeftBoard(stage: { isNotAFit: boolean }, enteredAt: Date, days: number, now: Date): boolean {
  return stage.isNotAFit && leavesBoardAt(enteredAt, days).getTime() <= now.getTime();
}

/** Whole days until a person leaves the board, never less than one while they still show. */
export function daysUntilLeaving(enteredAt: Date, days: number, now: Date): number {
  return Math.max(1, Math.ceil((leavesBoardAt(enteredAt, days).getTime() - now.getTime()) / DAY_MS));
}

/**
 * Where a person on the platform's own board was sent: the chair the
 * super admin chose for them. Kept on the person, under `details.sentTo`,
 * so they leave the board's stages and show under "Sent to a chair".
 */
export type SentTo = {
  siteId: string;
  /** "Clarence Williams" or "Ann Lee & Ben Ray", as they read when the person was sent. */
  chairs: string;
  /** The chair site's address. */
  address: string;
  /** When, as an ISO date and time. */
  at: string;
  /** Who chose the chair. */
  by: string;
  /** The person as they now stand on the chair's board. Set once they have arrived there. */
  leadId?: string;
};

/** Reads `details.sentTo` as stored. Anything that is not one gives null. */
export function readSentTo(details: Record<string, unknown> | null | undefined): SentTo | null {
  const raw = details?.sentTo;
  if (!raw || typeof raw !== "object") return null;
  const sent = raw as Record<string, unknown>;
  const text = (key: string) => (typeof sent[key] === "string" ? (sent[key] as string) : "");
  if (!text("siteId") || !text("at")) return null;
  return { siteId: text("siteId"), chairs: text("chairs"), address: text("address"), at: text("at"), by: text("by"), leadId: text("leadId") || undefined };
}

/** How the team is told somebody new arrived: the email's subject, and the Slack post's first line. */
export const ARRIVAL_HEADING: Record<Kind, string> = {
  guest: "New guest request",
  lead: "New CEO interview request",
  event: "New event sign-up",
  introduction: "New introduction request",
};

/** What a person asked for, in a few words, for the email that tells a team about them. */
export const ASKED_FOR: Record<Kind, string> = {
  guest: "a guest seat",
  lead: "a 15-minute call",
  event: "a place at an event",
  introduction: "an introduction",
};

/** "Leaves the board in 3 days". */
export function leavingNote(daysLeft: number): string {
  return `Leaves the board in ${daysLeft} ${daysLeft === 1 ? "day" : "days"}`;
}

/**
 * The states a person can say they are in, as asked on the platform's own
 * site: the fifty states and the District of Columbia, by name. The
 * two-letter code is what is stored.
 */
export const US_STATES = [
  ["AL", "Alabama"], ["AK", "Alaska"], ["AZ", "Arizona"], ["AR", "Arkansas"], ["CA", "California"], ["CO", "Colorado"],
  ["CT", "Connecticut"], ["DE", "Delaware"], ["DC", "District of Columbia"], ["FL", "Florida"], ["GA", "Georgia"], ["HI", "Hawaii"],
  ["ID", "Idaho"], ["IL", "Illinois"], ["IN", "Indiana"], ["IA", "Iowa"], ["KS", "Kansas"], ["KY", "Kentucky"],
  ["LA", "Louisiana"], ["ME", "Maine"], ["MD", "Maryland"], ["MA", "Massachusetts"], ["MI", "Michigan"], ["MN", "Minnesota"],
  ["MS", "Mississippi"], ["MO", "Missouri"], ["MT", "Montana"], ["NE", "Nebraska"], ["NV", "Nevada"], ["NH", "New Hampshire"],
  ["NJ", "New Jersey"], ["NM", "New Mexico"], ["NY", "New York"], ["NC", "North Carolina"], ["ND", "North Dakota"], ["OH", "Ohio"],
  ["OK", "Oklahoma"], ["OR", "Oregon"], ["PA", "Pennsylvania"], ["RI", "Rhode Island"], ["SC", "South Carolina"], ["SD", "South Dakota"],
  ["TN", "Tennessee"], ["TX", "Texas"], ["UT", "Utah"], ["VT", "Vermont"], ["VA", "Virginia"], ["WA", "Washington"],
  ["WV", "West Virginia"], ["WI", "Wisconsin"], ["WY", "Wyoming"],
] as const;

export const US_STATE_CODES = US_STATES.map(([code]) => code) as [string, ...string[]];

/** "Georgia" for "GA". Anything that is not a state's code is given back as it is. */
export function stateName(code: string | null | undefined): string {
  const found = US_STATES.find(([candidate]) => candidate === code);
  return found ? found[1] : (code ?? "");
}

/** "Atlanta, GA", leaving out what was not given. */
export function placeLine(city: string | null | undefined, state: string | null | undefined): string {
  return [city, state].filter(Boolean).join(", ");
}

/** "[Employees] · [revenue]", leaving out what was not given. */
export function sizeLine(employees: string | null | undefined, revenue: string | null | undefined): string {
  const parts = [employees ? `${employees} employees` : "", revenue ?? ""].filter(Boolean);
  return parts.join(" · ");
}

/**
 * The "Profession" filter's choices: only professions somebody on the
 * board has, those on the site's own list first and in its order, then
 * any other typed under "Other", A to Z.
 */
export function professionChoices(siteList: readonly string[], onBoard: readonly string[]): string[] {
  const present = new Map(onBoard.filter(Boolean).map((name) => [name.toLowerCase(), name] as const));
  const listed = siteList.filter((name) => present.has(name.toLowerCase()));
  const known = new Set(listed.map((name) => name.toLowerCase()));
  const others = [...present.values()].filter((name) => !known.has(name.toLowerCase())).sort((a, b) => a.localeCompare(b));
  return [...listed, ...others];
}

/* ------------------------------------------------------------------ what forms send */

export const line = (max: number) =>
  z
    .string()
    .transform((value) => value.replace(/\s+/g, " ").trim())
    .pipe(z.string().max(max, `Keep this to ${max} characters or fewer.`));

export const block = (max: number) =>
  z
    .string()
    .transform((value) => value.replace(/\r\n/g, "\n").trim())
    .pipe(z.string().max(max, `Keep this to ${max} characters or fewer.`));

export const emailAddress = z
  .string()
  .transform((value) => value.trim().toLowerCase())
  .pipe(
    z
      .string()
      .max(254, "That email address is too long.")
      .regex(/^[^@\s]+@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/, "Enter an email address, such as name@company.com."),
  );

/** A phone number as typed: digits with the usual punctuation, at least seven digits. */
export const phoneNumber = line(40).refine(
  (value) => /^[0-9+().\-\s]*(x|ext\.?)?[0-9\s]*$/i.test(value) && value.replace(/\D/g, "").length >= 7,
  "Enter a phone number with its area code.",
);

export const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

/** "Add a person" on the board. Only the name is needed. */
export const addPersonSchema = z.object({
  kind: z.enum(KINDS),
  name: line(160).pipe(z.string().min(1, "Enter the person's name.")),
  email: z.union([z.literal(""), emailAddress]),
  phone: z.union([z.literal(""), phoneNumber]),
  company: line(160),
  title: line(160),
  employees: z.union([z.literal(""), z.enum(EMPLOYEE_RANGES)]),
  revenue: z.union([z.literal(""), z.enum(REVENUE_RANGES)]),
  programId: z.union([z.literal(""), z.string().regex(/^[a-z0-9_]{1,20}$/)]),
  stageId: uuid,
  note: block(2000),
});
export type AddPersonInput = z.infer<typeof addPersonSchema>;

export const stageNameSchema = line(STAGE_NAME_MAX).pipe(z.string().min(1, "Give the stage a name."));

export const daysSchema = z.coerce
  .number("Enter a number of days.")
  .int("Enter a whole number of days.")
  .min(1, "Enter 1 day or more.")
  .max(MAX_NOT_A_FIT_DAYS, `Enter ${MAX_NOT_A_FIT_DAYS} days or fewer.`);

/** The first problem zod found for each field, by field name. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join(".");
    errors[key] ??= issue.message;
  }
  return errors;
}
