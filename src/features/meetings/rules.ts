import { z } from "zod";
import { internalNameProblem, suggestAddress } from "@/features/addresses/rules";
import { pageNameProblem } from "@/features/chair-page/rules";
import { PROFESSION_MAX } from "@/features/advisors/rules";
import { cleanIndustry, MAX_CHOSEN_INDUSTRIES } from "@/features/industries/rules";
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
  /** The guest form a new page of this type starts with, as the super admin set it. */
  guestForm: GuestFormDefaults;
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
export const ASK_FIELDS = ["phone", "company", "title", "employees", "revenue", "profession", "industries", "idealClient", "referredBy", "message"] as const;
export type AskField = (typeof ASK_FIELDS)[number];

/**
 * A meeting type's own guest form: the fields a new page starts with
 * ticked, and whether the company is a firm ("Firm", "Title or role"),
 * as it is for leaders of professional service firms. The super admin
 * sets it per type; a chair still ticks fields on and off per page.
 */
export type GuestFormDefaults = { ask: Record<AskField, boolean>; firm: boolean };

/** The six fields drawn, all ticked: the form every type had before types had their own. */
export const DRAWN_ASK: Record<AskField, boolean> = {
  phone: true,
  company: true,
  title: true,
  employees: true,
  revenue: true,
  profession: false,
  industries: false,
  idealClient: false,
  referredBy: false,
  message: true,
};

/** Reads a type's stored guest form, whatever was stored. Anything missing is as drawn. */
export function readGuestForm(raw: unknown): GuestFormDefaults {
  const form = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const ask = (form.ask && typeof form.ask === "object" ? form.ask : {}) as Record<string, unknown>;
  return {
    ask: Object.fromEntries(ASK_FIELDS.map((field) => [field, typeof ask[field] === "boolean" ? ask[field] : DRAWN_ASK[field]])) as Record<AskField, boolean>,
    firm: form.firm === true,
  };
}

export const guestFormSchema = z.object({
  ask: z.object(Object.fromEntries(ASK_FIELDS.map((field) => [field, z.boolean()])) as Record<AskField, z.ZodBoolean>),
  firm: z.boolean(),
});

/** What the set-up screen calls each field, as drawn, with a firm's words where the type asks about one. */
export function askLabels(firm: boolean): Record<"name" | "email" | AskField, string> {
  return {
    name: "Full name",
    email: "Email",
    phone: "Mobile phone",
    company: firm ? "Firm" : "Company",
    title: firm ? "Title or role" : "Title",
    employees: "Number of employees",
    revenue: "Annual revenue",
    profession: "Profession",
    industries: "Industries served",
    idealClient: "Their ideal client",
    referredBy: "Who referred them",
    message: "A short message",
  };
}

/** "Ask guests for", as drawn, with the fields added since: the first two are always ticked. */
export function askList(firm: boolean): { id: "name" | "email" | AskField; label: string }[] {
  const labels = askLabels(firm);
  return (["name", "email", ...ASK_FIELDS] as const).map((id) => ({ id, label: labels[id] }));
}

/** The drawn list, with a company's words. */
export const ASK_LIST = askList(false);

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
  /** The group the meeting is for, or empty: its chairs are the ones the page names. */
  groupId: string;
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

/** A new page for a meeting type: its wording and guest form filled in, every section but Location on, and the people to send requests to ticked. */
export function startingDoc(program: Program, recipientIds: string[], groupId = ""): MeetingDoc {
  return {
    programId: program.id,
    groupId,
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
    ask: { ...program.guestForm.ask },
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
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
    groupId: UUID.test(text(doc.groupId, 36)) ? text(doc.groupId, 36) : "",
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
    // A page saved before a field existed keeps the form it had: the drawn fields on, the later ones off.
    ask: Object.fromEntries(ASK_FIELDS.map((field) => [field, flag(ask[field], DRAWN_ASK[field])])) as Record<AskField, boolean>,
  };
}

export function sameDoc(a: MeetingDoc, b: MeetingDoc): boolean {
  return JSON.stringify(readDoc(a)) === JSON.stringify(readDoc(b));
}

/* ------------------------------------------------------------------ what the set-up screen sends */

const clock = z.union([z.literal(""), z.string().refine(isClock, "Enter a time, such as 8:00 AM.")]);

export const meetingSchema = z.object({
  programId: z.string().regex(/^[a-z0-9_]{1,20}$/),
  groupId: z.union([z.literal(""), uuid]).default(""),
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
  ask: guestFormSchema.shape.ask,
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

/**
 * One of the site's groups, as the set-up screen needs it: for the page
 * name, for the Group choice under the type, and for who "Send requests
 * to" starts with.
 */
export type GroupChoice = {
  id: string;
  /** The group's public name, or empty: page names never carry its Vistage name or number. */
  name: string;
  /** How the dashboard names it: its Vistage name or number, for the chair's own screen. */
  label: string;
  programId: string | null;
  /** The chairs who lead it, by membership id. */
  chairMemberIds: string[];
};

/**
 * Who "Send requests to" starts with for a page of a group: the group's
 * chairs, and the assistants who get the board's new-person email. With
 * no group, or none of its chairs on the team yet, everyone who starts
 * ticked.
 */
export function startingRecipients(
  people: readonly { memberId: string; role: "chair" | "co_chair" | "assistant"; startsTicked: boolean }[],
  group: Pick<GroupChoice, "chairMemberIds"> | null,
): string[] {
  const ticked = people.filter((person) => person.startsTicked);
  const leaders = group ? ticked.filter((person) => person.role !== "assistant" && group.chairMemberIds.includes(person.memberId)) : [];
  if (leaders.length === 0) return ticked.map((person) => person.memberId);
  return [...leaders, ...ticked.filter((person) => person.role === "assistant")].map((person) => person.memberId);
}

/**
 * The group a meeting page is for, by its public name: the page's own
 * group, else the first of the site's groups of the page's type led by a
 * chair the page sends requests to, else the first of that type. Empty
 * when the group has no public name, or no group has the type.
 */
export function groupNameFor(groups: readonly GroupChoice[], doc: Pick<MeetingDoc, "programId" | "sendTo" | "groupId">): string {
  const own = doc.groupId ? groups.find((group) => group.id === doc.groupId) : undefined;
  if (own) return own.name.trim();
  const ofType = groups.filter((group) => group.programId === doc.programId);
  const led = ofType.find((group) => group.chairMemberIds.some((memberId) => doc.sendTo.includes(memberId)));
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

/**
 * The fields the guest request form asks for, and whether it asks about a
 * firm. Annual revenue needs both the chair's tick and a program that asks for it.
 */
export type FormFields = Record<AskField, boolean> & { firm: boolean };

export function formFields(doc: Pick<MeetingDoc, "ask">, program: Pick<Program, "askRevenue" | "guestForm">): FormFields {
  return { ...doc.ask, revenue: doc.ask.revenue && program.askRevenue, firm: program.guestForm.firm };
}

/** The lists a guest chooses from: the site's professions and the platform's industries. */
export type GuestChoices = { professions: string[]; industries: string[] };

/** The value of "Other" in the profession list and among the industries. */
export const OTHER = "__other";

const CONSENT = "Tick the box to agree to be contacted. We cannot take your request without it.";

/** What the guest form sends, before it is checked. Industries are every box ticked. */
export type GuestValues = Record<string, string | string[] | undefined>;

/**
 * The check a guest request must pass, made for the fields this page
 * asks for and the lists it offers. A field the page does not ask for is
 * ignored, whatever was sent. Everything asked is needed, except the
 * message, the ideal client and who referred them.
 */
export function guestRequestSchema(fields: FormFields, choices: GuestChoices = { professions: [], industries: [] }) {
  const skipped = z
    .any()
    .optional()
    .transform(() => "");
  const optional = (max: number) =>
    line(max)
      .optional()
      .transform((value) => value ?? "");
  const needed = (max: number, message: string) => line(max).pipe(z.string().min(1, message));
  const many = z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((value) => (value === undefined ? [] : Array.isArray(value) ? value : [value]));
  const professions = new Map(choices.professions.map((name) => [name.toLowerCase(), name]));
  const industries = new Map(choices.industries.map((name) => [name.toLowerCase(), name]));
  return z
    .object({
      name: needed(160, "Enter your full name."),
      email: z.string().min(1, "Enter your email address.").pipe(emailAddress),
      phone: fields.phone ? z.string().min(1, "Enter your mobile phone number.").pipe(phoneNumber) : skipped,
      company: fields.company ? needed(160, fields.firm ? "Enter your firm." : "Enter your company.") : skipped,
      title: fields.title ? needed(160, fields.firm ? "Enter your title or role." : "Enter your title.") : skipped,
      employees: fields.employees ? z.enum(EMPLOYEE_RANGES, "Choose the number of employees.") : skipped,
      revenue: fields.revenue ? z.enum(REVENUE_RANGES, "Choose the annual revenue.") : skipped,
      profession: fields.profession ? z.string().max(PROFESSION_MAX + 10).optional().default("") : skipped,
      professionOther: fields.profession ? optional(PROFESSION_MAX) : skipped,
      industries: fields.industries ? many : z.any().optional().transform((): string[] => []),
      industryOther: fields.industries ? z.string().optional() : skipped,
      industryOtherText: fields.industries ? optional(200) : skipped,
      idealClient: fields.idealClient ? optional(300) : skipped,
      referredBy: fields.referredBy ? optional(160) : skipped,
      message: fields.message
        ? block(2000)
            .optional()
            .transform((value) => value ?? "")
        : skipped,
      consent: z.literal("yes", CONSENT),
    })
    // Run with the other checks, so a guest sees every message at once. A value may still be one that failed its own check.
    .superRefine(
      (value, ctx) => {
        const said = (key: string) => {
          const raw = (value as Record<string, unknown>)[key];
          return typeof raw === "string" ? raw.trim() : "";
        };
        if (fields.profession) {
          const profession = said("profession");
          if (!profession) ctx.addIssue({ code: "custom", path: ["profession"], message: "Choose your profession." });
          else if (profession === OTHER) {
            if (!said("professionOther")) ctx.addIssue({ code: "custom", path: ["professionOther"], message: "Enter your profession." });
          } else if (!professions.has(profession.toLowerCase())) {
            ctx.addIssue({ code: "custom", path: ["profession"], message: "Choose your profession from the list, or choose Other." });
          }
        }
        if (fields.industries) {
          const ticked = Array.isArray(value.industries) ? value.industries.filter((name): name is string => typeof name === "string") : [];
          const other = said("industryOther") === "yes";
          if (ticked.length === 0 && !other) ctx.addIssue({ code: "custom", path: ["industries"], message: "Choose at least one industry you serve." });
          if (ticked.some((name) => !industries.has(name.toLowerCase()))) {
            ctx.addIssue({ code: "custom", path: ["industries"], message: "Choose industries from the list, or tick Other." });
          }
          if (other && !said("industryOtherText")) ctx.addIssue({ code: "custom", path: ["industryOtherText"], message: "Enter the other industries you serve." });
        }
      },
      { when: () => true },
    )
    .transform((value) => {
      const chosen = value.industries.flatMap((name) => industries.get(name.toLowerCase()) ?? []);
      const typed = value.industryOther === "yes" ? value.industryOtherText.split(/[,;\n]/).map(cleanIndustry) : [];
      const served = [...new Map([...chosen, ...typed].filter(Boolean).map((name) => [name.toLowerCase(), name] as const)).values()].slice(0, MAX_CHOSEN_INDUSTRIES);
      const profession = !fields.profession ? "" : value.profession === OTHER ? value.professionOther : (professions.get(value.profession.toLowerCase()) ?? "");
      return {
        name: value.name,
        email: value.email,
        phone: value.phone,
        company: value.company,
        title: value.title,
        employees: value.employees,
        revenue: value.revenue,
        profession,
        industries: served,
        idealClient: value.idealClient,
        referredBy: value.referredBy,
        message: value.message,
        consent: value.consent,
      };
    });
}
export type GuestRequest = z.infer<ReturnType<typeof guestRequestSchema>>;
