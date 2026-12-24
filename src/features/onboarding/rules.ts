import { z } from "zod";
import { groupSchema, MAX_GROUPS, MODES, typedLink, type Mode } from "@/features/chair-page/rules";
import { TEMPLATES, type Template } from "@/features/front-page/settings";
import { isClock, isDate, isTimeZone } from "@/features/time/zones";

/**
 * Get started: the rules of a chair's first set-up.
 *
 * The steps follow the set-up questions a Vistage Chair answers in
 * Insta Newsletter (About you, Your groups, Meeting logistics), so a
 * chair meets the same questions in the same order in both products, and
 * `newsletter.ts` can hand one set of answers from one to the other.
 *
 * Nothing a step collects is kept twice. A name is saved to the chair's
 * profile, a group to `groups`, a meeting to its meeting page and the
 * template to the front page's draft, through the same functions the
 * ordinary screens use. Only what has no other home is kept with the
 * chair's progress: how the group usually meets, and which meeting page
 * each next-meeting date made.
 *
 * No server imports here on purpose: the screen and the tests read it too.
 */

export const STEP_KEYS = ["about", "groups", "logistics", "website", "review"] as const;
export type StepKey = (typeof STEP_KEYS)[number];

export const STEP_INFO: Record<StepKey, { title: string; lead: string }> = {
  about: {
    title: "About you",
    lead: "How you appear on your site and in the emails sent in your name. Only your name is needed now. You can change any of it later under Profile & integrations.",
  },
  groups: {
    title: "Your groups",
    lead: "Add each group you chair. Each one gets a card on your chair page, and its type decides the wording its meeting pages start with.",
  },
  logistics: {
    title: "When and where you meet",
    lead: "Your time zone and how your group usually meets. Give a date for the next meeting and a meeting page is drafted for you, ready to review.",
  },
  website: {
    title: "Your website",
    lead: "Choose how your site looks and where people read about you. The design and footer reach visitors only when you publish on the last step. Your chair page is live as soon as you save this step.",
  },
  review: {
    title: "Review and publish",
    lead: "Check what you have set up. You can go back to any step, and change everything later from the menu.",
  },
};

/** What the person may use on this site decides which steps they are shown. */
export type StepAccess = {
  /** Chair page is on: groups are listed there, and the page itself can be chosen. */
  chairPage: boolean;
  /** Group meeting pages is on: the time zone and the first meeting pages. */
  meetings: boolean;
  /** The account has a front page: its design and footer. A free account has none. */
  frontPage: boolean;
};

/** The steps for one chair, in order. A step whose feature is off is left out. */
export function stepsFor(access: StepAccess): StepKey[] {
  return STEP_KEYS.filter((key) => {
    if (key === "groups") return access.chairPage;
    if (key === "logistics") return access.meetings;
    if (key === "website") return access.frontPage;
    return true;
  });
}

export function isStepKey(value: unknown): value is StepKey {
  return typeof value === "string" && (STEP_KEYS as readonly string[]).includes(value);
}

/** The step after this one, or null on the last. */
export function nextStep(steps: readonly StepKey[], current: StepKey): StepKey | null {
  const at = steps.indexOf(current);
  return at >= 0 && at < steps.length - 1 ? steps[at + 1] : null;
}

export function previousStep(steps: readonly StepKey[], current: StepKey): StepKey | null {
  const at = steps.indexOf(current);
  return at > 0 ? steps[at - 1] : null;
}

/** Where a chair picks up: the first step not ticked off, else the last. */
export function resumeStep(steps: readonly StepKey[], completed: readonly string[]): StepKey {
  return steps.find((step) => !completed.includes(step)) ?? steps[steps.length - 1];
}

/**
 * The step on screen: none once set-up is finished, whatever was asked
 * for; else the step asked for, when the chair has it; else where they
 * left off.
 */
export function stepToShow(input: { status: string; steps: readonly StepKey[]; completed: readonly string[]; asked: unknown }): StepKey | null {
  if (input.status === "completed") return null;
  return isStepKey(input.asked) && input.steps.includes(input.asked) ? input.asked : resumeStep(input.steps, input.completed);
}

/** "2 of 5 steps done". The last step is done when set-up is finished. */
export function progress(steps: readonly StepKey[], completed: readonly string[]): { done: number; total: number; percent: number } {
  const done = steps.filter((step) => completed.includes(step)).length;
  return { done, total: steps.length, percent: steps.length === 0 ? 100 : Math.round((done / steps.length) * 100) };
}

/* ------------------------------------------------------------------ how the group usually meets */

/** The same choices, with the same stored values, as Insta Newsletter's "Meeting logistics". */
export const CADENCES = ["monthly", "six_weeks", "other"] as const;
export type Cadence = (typeof CADENCES)[number];
export const CADENCE_LABEL: Record<Cadence, string> = {
  monthly: "Monthly",
  six_weeks: "Every six weeks",
  other: "Other",
};

export const ORDINALS = ["first", "second", "third", "fourth", "last"] as const;
export type Ordinal = (typeof ORDINALS)[number];
export const ORDINAL_LABEL: Record<Ordinal, string> = {
  first: "First",
  second: "Second",
  third: "Third",
  fourth: "Fourth",
  last: "Last",
};

export const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday"] as const;
export type Weekday = (typeof WEEKDAYS)[number];
export const WEEKDAY_LABEL: Record<Weekday, string> = {
  monday: "Monday",
  tuesday: "Tuesday",
  wednesday: "Wednesday",
  thursday: "Thursday",
  friday: "Friday",
};

/** How the group usually meets. Empty means "not said yet". */
export type UsualMeeting = {
  cadence: Cadence | "";
  ordinal: Ordinal | "";
  weekday: Weekday | "";
  /** How the schedule works, when it is neither monthly nor every six weeks. */
  note: string;
  /** HH:MM in the site's time zone, or empty. */
  startTime: string;
  endTime: string;
  venueName: string;
  venueAddress: string;
};

export const NO_USUAL_MEETING: UsualMeeting = {
  cadence: "",
  ordinal: "",
  weekday: "",
  note: "",
  startTime: "",
  endTime: "",
  venueName: "",
  venueAddress: "",
};

/** "Second Tuesday of each month", "Every six weeks", the chair's own words, or empty. */
export function scheduleSentence(usual: Pick<UsualMeeting, "cadence" | "ordinal" | "weekday" | "note">): string {
  if (usual.cadence === "monthly") {
    if (usual.ordinal && usual.weekday) return `${ORDINAL_LABEL[usual.ordinal]} ${WEEKDAY_LABEL[usual.weekday]} of each month`;
    return "Monthly";
  }
  if (usual.cadence === "six_weeks") return "Every six weeks";
  if (usual.cadence === "other") return usual.note;
  return "";
}

/** "Venue, address" as a meeting page's Location holds it, held to that field's length. */
export function venueLine(usual: Pick<UsualMeeting, "venueName" | "venueAddress">): string {
  return [usual.venueName, usual.venueAddress].map((part) => part.trim()).filter(Boolean).join(", ").slice(0, 300);
}

/* ------------------------------------------------------------------ what is kept with the chair's progress */

/** The meeting page a next-meeting date made, by the group (or "first") it was asked for. */
export type MadeMeeting = { pageId: string; date: string };

/** A group's row on "When and where you meet" for a chair with no group yet. */
export const FIRST_MEETING = "first";

/** How many made meeting pages are remembered. */
export const MAX_MADE_MEETINGS = 60;

export type OnboardingAnswers = {
  usual: UsualMeeting;
  meetings: Record<string, MadeMeeting>;
};

const str = (value: unknown, max: number): string => (typeof value === "string" ? value.slice(0, max) : "");
const oneOf = <T extends string>(value: unknown, allowed: readonly T[]): T | "" => allowed.find((item) => item === value) ?? "";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Reads stored answers, whatever was stored, into the shape the screens expect. */
export function readAnswers(raw: unknown): OnboardingAnswers {
  const doc = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const usual = (doc.usual && typeof doc.usual === "object" ? doc.usual : {}) as Record<string, unknown>;
  const startTime = str(usual.startTime, 5);
  const endTime = str(usual.endTime, 5);
  const meetings: Record<string, MadeMeeting> = {};
  const stored = (doc.meetings && typeof doc.meetings === "object" ? doc.meetings : {}) as Record<string, unknown>;
  // A chair may list twelve groups and replace some over time; pages that are gone are forgotten at the next save.
  for (const [ref, value] of Object.entries(stored).slice(0, MAX_MADE_MEETINGS)) {
    if (ref !== FIRST_MEETING && !UUID.test(ref)) continue;
    const made = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
    const pageId = str(made.pageId, 36);
    const date = str(made.date, 10);
    if (UUID.test(pageId) && isDate(date)) meetings[ref] = { pageId, date };
  }
  return {
    usual: {
      cadence: oneOf(usual.cadence, CADENCES),
      ordinal: oneOf(usual.ordinal, ORDINALS),
      weekday: oneOf(usual.weekday, WEEKDAYS),
      note: str(usual.note, 160),
      startTime: isClock(startTime) ? startTime : "",
      endTime: isClock(endTime) ? endTime : "",
      venueName: str(usual.venueName, 120),
      venueAddress: str(usual.venueAddress, 300),
    },
    meetings,
  };
}

/* ------------------------------------------------------------------ what each step sends */

const line = (max: number) =>
  z
    .string()
    .transform((value) => value.replace(/\s+/g, " ").trim())
    .pipe(z.string().max(max, `Keep this to ${max} characters or fewer.`));

const clock = z.union([z.literal(""), z.string().refine(isClock, "Enter a time, such as 8:00 AM.")]);
const optional = <T extends string>(allowed: readonly T[]) => z.union([z.literal(""), z.enum(allowed)]);

/** "Your groups": the chair's whole list, in order. */
export const groupsSchema = z.object({
  groups: z.array(groupSchema).max(MAX_GROUPS, `You can list ${MAX_GROUPS} groups.`),
});
export type GroupsInput = z.infer<typeof groupsSchema>;

/** One next-meeting date: for a group, or the one row a chair with no group yet is given. */
export const meetingDateSchema = z.object({
  ref: z.union([z.literal(FIRST_MEETING), z.string().regex(UUID)]),
  /** Only read for the "first" row: a group's own type decides otherwise. */
  programId: z.string().regex(/^[a-z0-9_]{0,20}$/),
  date: z.union([z.literal(""), z.string().refine(isDate, "Choose a date.")]),
});

/** "When and where you meet". */
export const logisticsSchema = z.object({
  timeZone: z.string().refine(isTimeZone, "Choose a time zone."),
  cadence: optional(CADENCES),
  ordinal: optional(ORDINALS),
  weekday: optional(WEEKDAYS),
  note: line(160),
  startTime: clock,
  endTime: clock,
  venueName: line(120),
  venueAddress: line(300),
  meetings: z.array(meetingDateSchema).max(MAX_GROUPS + 1),
});
export type LogisticsInput = z.infer<typeof logisticsSchema>;

/** What must be right about the usual meeting before it is saved, by field. */
export function logisticsProblems(values: Pick<LogisticsInput, "startTime" | "endTime">): Record<string, string> {
  const errors: Record<string, string> = {};
  if (values.startTime && values.endTime && values.endTime <= values.startTime) errors.endTime = "The end time must be after the start time.";
  return errors;
}

/** The usual meeting as it is stored: a week and a day only for a monthly group, a note only for "Other". */
export function usualFrom(values: LogisticsInput): UsualMeeting {
  const monthly = values.cadence === "monthly";
  return {
    cadence: values.cadence,
    ordinal: monthly ? values.ordinal : "",
    weekday: monthly ? values.weekday : "",
    note: values.cadence === "other" ? values.note : "",
    startTime: values.startTime,
    endTime: values.endTime,
    venueName: values.venueName,
    venueAddress: values.venueAddress,
  };
}

/** "Your website". The chair page part is only read while Chair page is on. */
export const websiteSchema = z.object({
  template: z.enum(TEMPLATES),
  businessLine: line(200),
  address: line(300),
  chairPageMode: z.enum(MODES),
  vistageUrl: typedLink,
});
export type WebsiteInput = z.infer<typeof websiteSchema>;

/** Which of a refused step's messages belong to which field. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    // A problem inside one group, or one meeting date, is marked on that row.
    const [field, index, inner] = issue.path;
    const key = typeof index === "number" ? `${String(field)}.${index}${typeof inner === "string" ? `.${inner}` : ""}` : String(field);
    errors[key] ??= issue.message;
  }
  return errors;
}

/* ------------------------------------------------------------------ what a step still needs */

/** The facts the steps are checked against, read from where each one really lives. */
export type SetupFacts = {
  firstName: string;
  lastName: string;
  groupCount: number;
};

/**
 * What a step still needs before it can be ticked off, in plain words.
 * Only the chair's name is needed to finish: everything else can wait.
 */
export function stepNeeds(step: StepKey, facts: SetupFacts): string[] {
  if (step === "about") {
    const needs: string[] = [];
    if (!facts.firstName.trim()) needs.push("your first name");
    if (!facts.lastName.trim()) needs.push("your last name");
    return needs;
  }
  if (step === "groups") return facts.groupCount > 0 ? [] : ["at least one group"];
  return [];
}

/** What finishing still needs: the answers no site can do without. */
export function finishNeeds(facts: SetupFacts): string[] {
  return stepNeeds("about", facts);
}

/** "A", "A and B", "A, B and C". */
export function listOf(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

export type { Mode, Template };
