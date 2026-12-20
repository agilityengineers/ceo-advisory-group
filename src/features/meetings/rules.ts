import { z } from "zod";
import { internalNameProblem, suggestAddress } from "@/features/addresses/rules";
import { pageNameProblem } from "@/features/chair-page/rules";
import { block, emailAddress, EMPLOYEE_RANGES, line, phoneNumber, REVENUE_RANGES, uuid } from "@/features/leads/rules";
import { formatClock, isClock, isDate } from "@/features/time/zones";

/**
 * A group meeting page's rules: what a page holds, what the set-up screen
 * may send, what a page needs before it can be published, and which
 * fields its guest request form asks for.
 *
 * No server imports here on purpose: the set-up screen, the public page
 * and the tests all read it.
 */

/** A meeting type as the pages need it: one of the Vistage programs, or "Custom event". */
export type Program = {
  id: string;
  name: string;
  short: string;
  label: string;
  headline: string;
  lead: string;
  who: string;
  format: string;
  blurb: string;
  exploreUrl: string;
  hasProgram: boolean;
  askRevenue: boolean;
};

export const ATTENDS = ["in_person", "zoom", "both"] as const;
export type Attend = (typeof ATTENDS)[number];
export const ATTEND_LABEL: Record<Attend, string> = {
  in_person: "In person",
  zoom: "Zoom",
  both: "In person and Zoom",
};

/** The sections a chair can switch, in the order drawn. Meeting details and the form are always on. */
export const SECTION_IDS = ["location", "about", "agenda", "speaker", "program", "chair"] as const;
export type SectionId = (typeof SECTION_IDS)[number];

export const SECTIONS: { id: "details" | SectionId; name: string; desc: string }[] = [
  { id: "details", name: "Meeting details and guest request form", desc: "Title, date, time and the form guests fill in" },
  { id: "location", name: "Location", desc: "Off by default. Guests get the location once their seat is confirmed" },
  { id: "about", name: "What to expect", desc: "Who the meeting is for and how the group works" },
  { id: "agenda", name: "Agenda", desc: "The schedule for the day" },
  { id: "speaker", name: "Meet the speaker", desc: "A short introduction that links to the speaker page you attach under Speakers" },
  { id: "program", name: "About the program", desc: "Program summary with the Explore link and PDF download" },
  { id: "chair", name: "Chair profiles", desc: "Photo and short bio of the chair, or of both co-chairs" },
];

/** What a guest can be asked for besides their name and email, which are always asked. */
export const ASK_FIELDS = ["phone", "company", "title", "employees", "revenue", "message"] as const;
export type AskField = (typeof ASK_FIELDS)[number];

/** "Ask guests for", as drawn: the first two are always ticked. */
export const ASK_LIST: { id: "name" | "email" | AskField; label: string }[] = [
  { id: "name", label: "Full name" },
  { id: "email", label: "Email" },
  { id: "phone", label: "Mobile phone" },
  { id: "company", label: "Company" },
  { id: "title", label: "Title" },
  { id: "employees", label: "Number of employees" },
  { id: "revenue", label: "Annual revenue" },
  { id: "message", label: "A short message" },
];

export type AgendaItem = { time: string; text: string };

export const MAX_AGENDA = 20;
export const MAX_GUEST_SEATS = 500;
/** The most people "Send requests to" can hold. */
export const MAX_RECIPIENTS = 20;

/** What stops a page with nobody on "Send requests to" from being published. */
export const NOBODY_GETS_REQUESTS = "Nobody would get this page's guest requests. Tick at least one person under Send requests to.";

/** One group meeting page, as a draft or as published. */
export type MeetingDoc = {
  programId: string;
  slug: string;
  /**
   * The chair chose the page name: typed it, or published the page. Until
   * then it follows the group, the type and the date (`suggestSlug`).
   */
  slugTyped: boolean;
  headline: string;
  lead: string;
  who: string;
  format: string;
  /** YYYY-MM-DD, or empty until the chair has chosen. */
  date: string;
  /** HH:MM in the site's time zone, or empty. */
  startTime: string;
  endTime: string;
  attend: Attend;
  /** Venue address or Zoom link. Only shown when Location is switched on. */
  where: string;
  guestSeats: number | null;
  sections: Record<SectionId, boolean>;
  agenda: AgendaItem[];
  /**
   * "Send requests to": everyone emailed each guest request, by membership
   * id. Chairs, co-chairs, and assistants who can use Guests & leads. The
   * form names the chairs on it, never an assistant.
   */
  sendTo: string[];
  ask: Record<AskField, boolean>;
};

/** The agenda a new page starts with, as drawn. */
export const STARTING_AGENDA: AgendaItem[] = [
  { time: "", text: "Welcome and introductions" },
  { time: "", text: "Speaker workshop" },
  { time: "", text: "Issue processing with the group" },
  { time: "", text: "Wrap-up and next steps" },
];

/** A custom event has no wording of its own: the design's bracketed lines are hints, not text. */
export const CUSTOM_HINTS = {
  lead: "One or two sentences on what this event is and why someone should come.",
  who: "Who this event is for.",
  format: "What guests can expect.",
};

/** The wording a meeting type fills in. */
export function wordingFor(program: Program): Pick<MeetingDoc, "headline" | "lead" | "who" | "format"> {
  if (!program.hasProgram) return { headline: program.headline, lead: "", who: "", format: "" };
  return { headline: program.headline, lead: program.lead, who: program.who, format: program.format };
}

/** A new page for a meeting type: its wording filled in, every section but Location on, and the people to send requests to ticked. */
export function startingDoc(program: Program, recipientIds: string[]): MeetingDoc {
  return {
    programId: program.id,
    slug: "",
    slugTyped: false,
    ...wordingFor(program),
    date: "",
    startTime: "",
    endTime: "",
    attend: "in_person",
    where: "",
    guestSeats: null,
    sections: { location: false, about: true, agenda: true, speaker: true, program: true, chair: true },
    agenda: STARTING_AGENDA.map((item) => ({ ...item })),
    sendTo: [...recipientIds],
    ask: { phone: true, company: true, title: true, employees: true, revenue: true, message: true },
  };
}

const text = (value: unknown, max: number): string => (typeof value === "string" ? value.slice(0, max) : "");
const flag = (value: unknown, fallback: boolean): boolean => (typeof value === "boolean" ? value : fallback);

/** Reads a stored page, whatever was stored, into the shape the pages expect. */
export function readDoc(raw: unknown): MeetingDoc {
  const doc = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const sections = (doc.sections && typeof doc.sections === "object" ? doc.sections : {}) as Record<string, unknown>;
  const ask = (doc.ask && typeof doc.ask === "object" ? doc.ask : {}) as Record<string, unknown>;
  const seats = typeof doc.guestSeats === "number" && Number.isInteger(doc.guestSeats) && doc.guestSeats >= 0 ? Math.min(doc.guestSeats, MAX_GUEST_SEATS) : null;
  const attend = ATTENDS.find((value) => value === doc.attend) ?? "in_person";
  const date = text(doc.date, 10);
  const startTime = text(doc.startTime, 5);
  const endTime = text(doc.endTime, 5);
  return {
    programId: text(doc.programId, 20) || "custom",
    slug: text(doc.slug, 60),
    // A page saved before the name was followed has a name somebody chose.
    slugTyped: flag(doc.slugTyped, true),
    headline: text(doc.headline, 200),
    lead: text(doc.lead, 600),
    who: text(doc.who, 400),
    format: text(doc.format, 400),
    date: isDate(date) ? date : "",
    startTime: isClock(startTime) ? startTime : "",
    endTime: isClock(endTime) ? endTime : "",
    attend,
    where: text(doc.where, 300),
    guestSeats: seats,
    sections: {
      location: flag(sections.location, false),
      about: flag(sections.about, true),
      agenda: flag(sections.agenda, true),
      speaker: flag(sections.speaker, true),
      program: flag(sections.program, true),
      chair: flag(sections.chair, true),
    },
    agenda: (Array.isArray(doc.agenda) ? doc.agenda : [])
      .slice(0, MAX_AGENDA)
      .flatMap((item): AgendaItem[] => {
        if (!item || typeof item !== "object") return [];
        const row = item as Record<string, unknown>;
        const time = text(row.time, 5);
        const label = text(row.text, 200);
        return label ? [{ time: isClock(time) ? time : "", text: label }] : [];
      }),
    sendTo: (Array.isArray(doc.sendTo) ? doc.sendTo : []).filter((id): id is string => typeof id === "string").slice(0, MAX_RECIPIENTS),
    ask: {
      phone: flag(ask.phone, true),
      company: flag(ask.company, true),
      title: flag(ask.title, true),
      employees: flag(ask.employees, true),
      revenue: flag(ask.revenue, true),
      message: flag(ask.message, true),
    },
  };
}

export function sameDoc(a: MeetingDoc, b: MeetingDoc): boolean {
  return JSON.stringify(readDoc(a)) === JSON.stringify(readDoc(b));
}

/* ------------------------------------------------------------------ what the set-up screen sends */

const clock = z.union([z.literal(""), z.string().refine(isClock, "Enter a time, such as 8:00 AM.")]);

export const meetingSchema = z.object({
  programId: z.string().regex(/^[a-z0-9_]{1,20}$/),
  slug: z
    .string()
    .max(200)
    .transform((value) => value.trim().toLowerCase()),
  slugTyped: z.boolean().default(true),
  headline: line(200),
  lead: block(600),
  who: block(400),
  format: block(400),
  date: z.union([z.literal(""), z.string().refine(isDate, "Choose a date.")]),
  startTime: clock,
  endTime: clock,
  attend: z.enum(ATTENDS),
  where: line(300),
  guestSeats: z.union([
    z.null(),
    z
      .number("Enter a number of guest seats.")
      .int("Enter a whole number of guest seats.")
      .min(0, "Guest seats cannot be fewer than 0.")
      .max(MAX_GUEST_SEATS, `Enter ${MAX_GUEST_SEATS} guest seats or fewer.`),
  ]),
  sections: z.object({
    location: z.boolean(),
    about: z.boolean(),
    agenda: z.boolean(),
    speaker: z.boolean(),
    program: z.boolean(),
    chair: z.boolean(),
  }),
  agenda: z.array(z.object({ time: clock, text: line(200) })).max(MAX_AGENDA, `An agenda can have ${MAX_AGENDA} lines.`),
  sendTo: z.array(uuid).max(MAX_RECIPIENTS),
  ask: z.object({
    phone: z.boolean(),
    company: z.boolean(),
    title: z.boolean(),
    employees: z.boolean(),
    revenue: z.boolean(),
    message: z.boolean(),
  }),
});
export type MeetingInput = z.infer<typeof meetingSchema>;

/** What must be right before a page can be saved, by field. */
export function draftProblems(doc: MeetingDoc): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!doc.headline) errors.headline = "Enter a page headline.";
  const slug = pageNameProblem(doc.slug);
  if (slug) errors.slug = doc.slug ? slug : "Enter a short page name, such as march-guest-day.";
  const internal = internalNameProblem(doc.slug);
  if (!slug && internal) errors.slug = internal;
  if (doc.startTime && doc.endTime && doc.endTime <= doc.startTime) errors.endTime = "The end time must be after the start time.";
  return errors;
}

/** What must also be right before visitors can see the page. */
export function publishProblems(doc: MeetingDoc): Record<string, string> {
  const errors = draftProblems(doc);
  if (!doc.date) errors.date = "Choose the meeting's date. A meeting page always shows its date.";
  if (doc.sections.location && !doc.where) errors.where = "Enter the venue address or Zoom link, or switch Location off.";
  if (doc.sendTo.length === 0) errors.sendTo = NOBODY_GETS_REQUESTS;
  return errors;
}

/**
 * A page name made from the group's public name, or the meeting type when
 * there is no group, and the month and year: "ceo-peer-group-january-2027".
 * An internal Vistage group name or number in the group's name is left out.
 */
export function suggestSlug(program: Pick<Program, "short">, date: string, groupName = ""): string {
  return suggestAddress(groupName, date) || suggestAddress(program.short, date) || "meeting";
}

/** A group a chair leads, as the page name needs it. */
export type GroupChoice = { name: string; programId: string | null; memberId: string };

/**
 * The group a meeting page is for, by name: the first of the site's groups
 * of the page's type, led by a chair the page sends requests to when
 * there is one. Empty when no group has the type.
 */
export function groupNameFor(groups: readonly GroupChoice[], doc: Pick<MeetingDoc, "programId" | "sendTo">): string {
  const ofType = groups.filter((group) => group.programId === doc.programId && group.name.trim());
  const led = ofType.find((group) => doc.sendTo.includes(group.memberId));
  return (led ?? ofType[0])?.name.trim() ?? "";
}

/* ------------------------------------------------------------------ what the public page shows */

export function meetingPath(slug: string): string {
  return `/meetings/${slug}`;
}

/** "Chief Executive · Guest invitation", or "Event invitation" for a custom event. */
export function pillText(program: Pick<Program, "short" | "hasProgram">): string {
  return program.hasProgram ? `${program.short} · Guest invitation` : "Event invitation";
}

/**
 * The agenda as printed. As drawn, the first line starts at the meeting's
 * start time and the last at its end time unless the chair gave them
 * times of their own.
 */
export function agendaRows(doc: Pick<MeetingDoc, "agenda" | "startTime" | "endTime">): { time: string; text: string }[] {
  const last = doc.agenda.length - 1;
  return doc.agenda.map((item, index) => {
    const time = item.time || (index === 0 ? doc.startTime : index === last && last > 0 ? doc.endTime : "");
    return { time: formatClock(time), text: item.text };
  });
}

/** The fields the guest request form asks for. Annual revenue needs both the chair's tick and a program that asks for it. */
export type FormFields = Record<AskField, boolean>;

export function formFields(doc: Pick<MeetingDoc, "ask">, program: Pick<Program, "askRevenue">): FormFields {
  return { ...doc.ask, revenue: doc.ask.revenue && program.askRevenue };
}

const CONSENT = "Tick the box to agree to be contacted. We cannot take your request without it.";

/**
 * The check a guest request must pass, made for the fields this page
 * asks for. A field the page does not ask for is ignored, whatever was
 * sent. Everything asked is needed, except the message.
 */
export function guestRequestSchema(fields: FormFields) {
  const skipped = z
    .any()
    .optional()
    .transform(() => "");
  const needed = (max: number, message: string) => line(max).pipe(z.string().min(1, message));
  return z.object({
    name: needed(160, "Enter your full name."),
    email: z.string().min(1, "Enter your email address.").pipe(emailAddress),
    phone: fields.phone ? z.string().min(1, "Enter your mobile phone number.").pipe(phoneNumber) : skipped,
    company: fields.company ? needed(160, "Enter your company.") : skipped,
    title: fields.title ? needed(160, "Enter your title.") : skipped,
    employees: fields.employees ? z.enum(EMPLOYEE_RANGES, "Choose the number of employees.") : skipped,
    revenue: fields.revenue ? z.enum(REVENUE_RANGES, "Choose the annual revenue.") : skipped,
    message: fields.message ? block(2000) : skipped,
    consent: z.literal("yes", CONSENT),
  });
}
export type GuestRequest = z.infer<ReturnType<typeof guestRequestSchema>>;
