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

/** "Leaves the board in 3 days". */
export function leavingNote(daysLeft: number): string {
  return `Leaves the board in ${daysLeft} ${daysLeft === 1 ? "day" : "days"}`;
}

/** "[Employees] · [revenue]", leaving out what was not given. */
export function sizeLine(employees: string | null | undefined, revenue: string | null | undefined): string {
  const parts = [employees ? `${employees} employees` : "", revenue ?? ""].filter(Boolean);
  return parts.join(" · ");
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
