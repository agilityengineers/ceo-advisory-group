import { z } from "zod";
import { internalNameProblem, publicPageName, suggestAddress } from "@/features/addresses/rules";
import { pageNameProblem } from "@/features/chair-page/rules";
import { block, emailAddress, line, phoneNumber, uuid } from "@/features/leads/rules";
import { ATTEND_LABEL, ATTENDS, type Attend } from "@/features/meetings/rules";
import { formatClock, formatDay, isClock, isDate, zonedInstant } from "@/features/time/zones";

/**
 * An event's rules: what an event page holds, what the set-up screen may
 * send, what an event needs before it can be published, who gets a seat,
 * when an event has ended, and the wording of each sign-up state.
 *
 * No server imports here on purpose: the set-up screen, the public page
 * and the tests all read it.
 */

export { ATTEND_LABEL, ATTENDS, type Attend };

export const SECTION_IDS = ["schedule", "speakers", "partners", "recap"] as const;
export type SectionId = (typeof SECTION_IDS)[number];

/** "Page sections", as drawn. */
export const SECTIONS: { id: SectionId; name: string; desc: string }[] = [
  { id: "schedule", name: "Schedule", desc: "Sessions grouped by day" },
  { id: "speakers", name: "Speakers", desc: "Photo, name and topic for each speaker" },
  { id: "partners", name: "Partners and sponsors", desc: "Presenting and supporting partners" },
  { id: "recap", name: "Recap and photos", desc: "Shown after the event ends, in place of the sign-up form" },
];

export const SIGNUP_MODES = ["instant", "request"] as const;
export type SignupMode = (typeof SIGNUP_MODES)[number];

export const PARTNER_LEVELS = ["presenting", "supporting"] as const;
export type PartnerLevel = (typeof PARTNER_LEVELS)[number];
export const LEVEL_LABEL: Record<PartnerLevel, string> = { presenting: "Presenting", supporting: "Supporting" };

export const PARTNER_ROLES = ["sponsor", "speaker", "cohost"] as const;
export type PartnerRole = (typeof PARTNER_ROLES)[number];
export const PARTNER_ROLE_LABEL: Record<PartnerRole, string> = { sponsor: "Sponsor", speaker: "Speaker", cohost: "Co-host" };

export const MAX_DAYS = 7;
export const MAX_SESSIONS = 40;
export const MAX_PARTNERS = 12;
export const MAX_SEATS = 5000;
export const MAX_RECAP_PHOTOS = 9;
export const MAX_GROUPS = 40;

export type Photo = { fileId: string; url: string };

/** Who speaks at a session: nobody named, the hosts, a chair, a speaker page, someone from a partner, or a typed name. */
export type SessionSpeaker =
  | { kind: "none" }
  | { kind: "hosts" }
  | { kind: "chair"; memberId: string }
  /** A speaker page. The name is kept as it was when saved, for when the page is taken down. */
  | { kind: "page"; speakerId: string; name: string }
  | { kind: "partner"; partnerId: string; name: string; detail: string }
  | { kind: "name"; name: string; detail: string };

export type Session = {
  id: string;
  title: string;
  /** 1 for the first day of the event. */
  day: number;
  /** HH:MM, or empty. */
  time: string;
  /** A line on what the session covers. */
  about: string;
  speaker: SessionSpeaker;
};

export type Partner = {
  id: string;
  name: string;
  website: string;
  logo: Photo | null;
  about: string;
  level: PartnerLevel;
  role: PartnerRole;
};

export type Audience = {
  /** "All my groups". */
  allGroups: boolean;
  /** The site's groups ticked one by one, by id. */
  groupIds: string[];
  /** "Other chairs' groups · members of the co-hosting chairs". */
  otherChairs: boolean;
  /** "Guests and prospects · people who are not members yet". */
  guests: boolean;
  /** "Partner invitees · people a partner invites". */
  partnerInvitees: boolean;
};

export type Signup = {
  mode: SignupMode;
  limitSeats: boolean;
  seats: number | null;
  waitlist: boolean;
};

/** One event, as a draft or as published. */
export type EventDoc = {
  slug: string;
  /**
   * The chair chose the page name: typed it, or published the event. Until
   * then it follows the event's name and start date (`suggestSlug`).
   */
  slugTyped: boolean;
  name: string;
  description: string;
  /** YYYY-MM-DD. The end date is the start date for a one-day event. */
  startDate: string;
  endDate: string;
  /** HH:MM in the site's time zone, or empty. */
  startTime: string;
  endTime: string;
  attend: Attend;
  /** Venue address or Zoom link. An event always shows it. */
  where: string;
  audience: Audience;
  sessions: Session[];
  partners: Partner[];
  /**
   * The site's chairs shown under "Hosted by" and sent sign-ups, by
   * membership id. Chairs from other groups are not kept here: a co-host is
   * shown and sent sign-ups for as long as they have access.
   */
  hostMemberIds: string[];
  /**
   * Assistants who also get each sign-up email, by membership id. They are
   * never shown on the page: assistants do not appear on the site.
   */
  alsoSendTo: string[];
  signup: Signup;
  sections: Record<SectionId, boolean>;
  recap: string;
  recapPhotos: Photo[];
};

/** A short random id for a session or a partner, made in the browser. */
export function newItemId(): string {
  const bytes = new Uint8Array(9);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => (byte % 36).toString(36)).join("");
}

/**
 * A new event, as drawn: every audience and section ticked, seats limited
 * with a waitlist, the site's chairs as hosts, and the assistants who get
 * the board's new-person email told about sign-ups too.
 */
export function startingDoc(chairMemberIds: string[], assistantMemberIds: string[] = []): EventDoc {
  return {
    slug: "",
    slugTyped: false,
    name: "",
    description: "",
    startDate: "",
    endDate: "",
    startTime: "",
    endTime: "",
    attend: "in_person",
    where: "",
    audience: { allGroups: true, groupIds: [], otherChairs: true, guests: true, partnerInvitees: true },
    sessions: [
      { id: newItemId(), title: "Welcome and opening", day: 1, time: "", about: "", speaker: chairMemberIds[0] ? { kind: "chair", memberId: chairMemberIds[0] } : { kind: "hosts" } },
      { id: newItemId(), title: "Closing and next steps", day: 1, time: "", about: "", speaker: { kind: "hosts" } },
    ],
    partners: [],
    hostMemberIds: [...chairMemberIds],
    alsoSendTo: [...assistantMemberIds],
    signup: { mode: "instant", limitSeats: true, seats: null, waitlist: true },
    sections: { schedule: true, speakers: true, partners: true, recap: true },
    recap: "",
    recapPhotos: [],
  };
}

const text = (value: unknown, max: number): string => (typeof value === "string" ? value.slice(0, max) : "");
const flag = (value: unknown, fallback: boolean): boolean => (typeof value === "boolean" ? value : fallback);
const ID = /^[a-z0-9]{6,32}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ids = (value: unknown, max: number): string[] =>
  [...new Set((Array.isArray(value) ? value : []).filter((id): id is string => typeof id === "string" && UUID.test(id)))].slice(0, max);

function readPhoto(value: unknown): Photo | null {
  if (!value || typeof value !== "object") return null;
  const photo = value as Record<string, unknown>;
  const fileId = text(photo.fileId, 40);
  const url = text(photo.url, 300);
  return UUID.test(fileId) && url.startsWith("/files/") ? { fileId, url } : null;
}

function readSpeaker(value: unknown): SessionSpeaker {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  switch (raw.kind) {
    case "hosts":
      return { kind: "hosts" };
    case "chair":
      return typeof raw.memberId === "string" && UUID.test(raw.memberId) ? { kind: "chair", memberId: raw.memberId } : { kind: "none" };
    case "page":
      return typeof raw.speakerId === "string" && UUID.test(raw.speakerId) ? { kind: "page", speakerId: raw.speakerId, name: text(raw.name, 160) } : { kind: "none" };
    case "partner":
      return typeof raw.partnerId === "string" && ID.test(raw.partnerId)
        ? { kind: "partner", partnerId: raw.partnerId, name: text(raw.name, 160), detail: text(raw.detail, 160) }
        : { kind: "none" };
    case "name": {
      const name = text(raw.name, 160);
      return name ? { kind: "name", name, detail: text(raw.detail, 160) } : { kind: "none" };
    }
    default:
      return { kind: "none" };
  }
}

/** Reads a stored event, whatever was stored, into the shape the pages expect. */
export function readDoc(raw: unknown): EventDoc {
  const doc = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const audience = (doc.audience && typeof doc.audience === "object" ? doc.audience : {}) as Record<string, unknown>;
  const signup = (doc.signup && typeof doc.signup === "object" ? doc.signup : {}) as Record<string, unknown>;
  const sections = (doc.sections && typeof doc.sections === "object" ? doc.sections : {}) as Record<string, unknown>;
  const startDate = text(doc.startDate, 10);
  const endDate = text(doc.endDate, 10);
  const startTime = text(doc.startTime, 5);
  const endTime = text(doc.endTime, 5);
  const seats = typeof signup.seats === "number" && Number.isInteger(signup.seats) && signup.seats >= 0 ? Math.min(signup.seats, MAX_SEATS) : null;
  const partners = (Array.isArray(doc.partners) ? doc.partners : []).slice(0, MAX_PARTNERS).flatMap((item): Partner[] => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const id = text(row.id, 32);
    const name = text(row.name, 160);
    if (!ID.test(id) || !name) return [];
    return [
      {
        id,
        name,
        website: text(row.website, 500),
        logo: readPhoto(row.logo),
        about: text(row.about, 400),
        level: PARTNER_LEVELS.find((level) => level === row.level) ?? "supporting",
        role: PARTNER_ROLES.find((role) => role === row.role) ?? "sponsor",
      },
    ];
  });
  return {
    slug: text(doc.slug, 60),
    // An event saved before the name was followed has a name somebody chose.
    slugTyped: flag(doc.slugTyped, true),
    name: text(doc.name, 200),
    description: text(doc.description, 600),
    startDate: isDate(startDate) ? startDate : "",
    endDate: isDate(endDate) ? endDate : "",
    startTime: isClock(startTime) ? startTime : "",
    endTime: isClock(endTime) ? endTime : "",
    attend: ATTENDS.find((value) => value === doc.attend) ?? "in_person",
    where: text(doc.where, 300),
    audience: {
      allGroups: flag(audience.allGroups, true),
      groupIds: ids(audience.groupIds, MAX_GROUPS),
      otherChairs: flag(audience.otherChairs, true),
      guests: flag(audience.guests, true),
      partnerInvitees: flag(audience.partnerInvitees, true),
    },
    sessions: (Array.isArray(doc.sessions) ? doc.sessions : []).slice(0, MAX_SESSIONS).flatMap((item): Session[] => {
      if (!item || typeof item !== "object") return [];
      const row = item as Record<string, unknown>;
      const id = text(row.id, 32);
      const title = text(row.title, 200);
      const time = text(row.time, 5);
      if (!ID.test(id) || !title) return [];
      const day = typeof row.day === "number" && Number.isInteger(row.day) ? Math.min(Math.max(row.day, 1), MAX_DAYS) : 1;
      return [{ id, title, day, time: isClock(time) ? time : "", about: text(row.about, 300), speaker: readSpeaker(row.speaker) }];
    }),
    partners,
    hostMemberIds: ids(doc.hostMemberIds, 10),
    alsoSendTo: ids(doc.alsoSendTo, 10),
    signup: {
      mode: SIGNUP_MODES.find((mode) => mode === signup.mode) ?? "instant",
      limitSeats: flag(signup.limitSeats, true),
      seats,
      waitlist: flag(signup.waitlist, true),
    },
    sections: {
      schedule: flag(sections.schedule, true),
      speakers: flag(sections.speakers, true),
      partners: flag(sections.partners, true),
      recap: flag(sections.recap, true),
    },
    recap: text(doc.recap, 3000),
    recapPhotos: (Array.isArray(doc.recapPhotos) ? doc.recapPhotos : []).flatMap((photo) => readPhoto(photo) ?? []).slice(0, MAX_RECAP_PHOTOS),
  };
}

export function sameDoc(a: EventDoc, b: EventDoc): boolean {
  return JSON.stringify(readDoc(a)) === JSON.stringify(readDoc(b));
}

/* ------------------------------------------------------------------ days */

const DAY_MS = 24 * 60 * 60 * 1000;

function dayNumber(date: string): number {
  const [year, month, day] = date.split("-").map(Number);
  return Date.UTC(year, month - 1, day) / DAY_MS;
}

/** "2026-03-13" for "2026-03-12" and one day on. */
export function addDays(date: string, days: number): string {
  return new Date((dayNumber(date) + days) * DAY_MS).toISOString().slice(0, 10);
}

/** The last day of the event: its end date, or its start date when it runs for one day. */
export function lastDay(doc: Pick<EventDoc, "startDate" | "endDate">): string {
  return doc.endDate || doc.startDate;
}

/** How many days the event runs for. One until both dates are known. */
export function dayCount(doc: Pick<EventDoc, "startDate" | "endDate">): number {
  if (!doc.startDate || !doc.endDate || doc.endDate < doc.startDate) return 1;
  return Math.min(dayNumber(doc.endDate) - dayNumber(doc.startDate) + 1, MAX_DAYS);
}

/** The date of day `n` of the event. */
export function dateOfDay(doc: Pick<EventDoc, "startDate">, n: number): string {
  return doc.startDate ? addDays(doc.startDate, n - 1) : "";
}

/** "Thursday, March 12, 2026" for one day; "March 12 to March 13, 2026" for several. */
export function datesLine(doc: Pick<EventDoc, "startDate" | "endDate">): string {
  if (!doc.startDate) return "";
  if (dayCount(doc) === 1) return formatDay(doc.startDate);
  const at = (date: string, options: Intl.DateTimeFormatOptions) => {
    const [year, month, day] = date.split("-").map(Number);
    return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...options }).format(new Date(Date.UTC(year, month - 1, day)));
  };
  const sameYear = doc.startDate.slice(0, 4) === doc.endDate.slice(0, 4);
  const from = at(doc.startDate, sameYear ? { weekday: "long", month: "long", day: "numeric" } : { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  return `${from} to ${at(doc.endDate, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}`;
}

/** "Mar 12, 2026" or "Mar 12 to 13, 2026", for the dashboard. */
export function shortDates(doc: Pick<EventDoc, "startDate" | "endDate">): string {
  if (!doc.startDate) return "";
  const at = (date: string, options: Intl.DateTimeFormatOptions) => {
    const [year, month, day] = date.split("-").map(Number);
    return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...options }).format(new Date(Date.UTC(year, month - 1, day)));
  };
  if (dayCount(doc) === 1) return at(doc.startDate, { month: "short", day: "numeric", year: "numeric" });
  return `${at(doc.startDate, { month: "short", day: "numeric" })} to ${at(doc.endDate, { month: "short", day: "numeric", year: "numeric" })}`;
}

/* ------------------------------------------------------------------ before and after */

/**
 * The moment the event is over: its end time on its last day, in the
 * site's time zone, or the end of that day when it has no end time.
 */
export function endsAt(doc: Pick<EventDoc, "startDate" | "endDate" | "endTime">, timeZone: string): Date | null {
  const last = lastDay(doc);
  if (!isDate(last)) return null;
  return doc.endTime ? zonedInstant(last, doc.endTime, timeZone) : zonedInstant(addDays(last, 1), "00:00", timeZone);
}

/** Worked out when the page is read: there is no timer. An event with no date has not ended. */
export function hasEnded(doc: Pick<EventDoc, "startDate" | "endDate" | "endTime">, timeZone: string, now: Date): boolean {
  const end = endsAt(doc, timeZone);
  return end !== null && now.getTime() >= end.getTime();
}

/* ------------------------------------------------------------------ seats */

export type Place = "confirmed" | "requested" | "waitlist";

/** Seats left, or null when the event does not limit seats. Never below zero. */
export function seatsLeft(signup: Signup, confirmed: number): number | null {
  if (!signup.limitSeats || signup.seats === null) return null;
  return Math.max(0, signup.seats - confirmed);
}

export function isFull(signup: Signup, confirmed: number): boolean {
  return seatsLeft(signup, confirmed) === 0;
}

/**
 * Where a new sign-up goes, given the confirmed seats right now: a seat
 * (instant confirmation), a request for the hosts (host approves), the
 * waitlist once the seats are gone, or nowhere when the event is full and
 * has no waitlist.
 */
export function placeFor(signup: Signup, confirmed: number): Place | null {
  if (isFull(signup, confirmed)) return signup.waitlist ? "waitlist" : null;
  return signup.mode === "instant" ? "confirmed" : "requested";
}

/** The form's state, as drawn: which wording it wears. */
export type FormKind = "instant" | "request" | "waitlist";

export function formKind(signup: Signup, confirmed: number): FormKind | null {
  const place = placeFor(signup, confirmed);
  if (!place) return null;
  return place === "waitlist" ? "waitlist" : signup.mode;
}

/** The drawn wording of each sign-up state. */
export const FORM_WORDING: Record<FormKind, { cta: string; title: string; note: string; button: string; thanksTitle: string; thanksNote: string }> = {
  instant: {
    cta: "Register",
    title: "Register for this event",
    note: "Tell us a little about you. You will get a confirmation by email right away.",
    button: "Register",
    thanksTitle: "You are registered",
    thanksNote: "A confirmation is on its way to your inbox.",
  },
  request: {
    cta: "Request a seat",
    title: "Request a seat",
    note: "Tell us a little about you. Your host will review your request and confirm your seat.",
    button: "Request my seat",
    thanksTitle: "Request received",
    thanksNote: "Your host will review your request and confirm your seat by email.",
  },
  waitlist: {
    cta: "Join the waitlist",
    title: "Join the waitlist",
    note: "This event is full. Add your name and we will email you if a seat opens up.",
    button: "Join the waitlist",
    thanksTitle: "You are on the waitlist",
    thanksNote: "We will email you if a seat opens up.",
  },
};

/** The thanks a person sees for where they landed, which can differ from the form they filled in. */
export function thanksFor(place: Place): FormKind {
  return place === "confirmed" ? "instant" : place === "requested" ? "request" : "waitlist";
}

/* ------------------------------------------------------------------ sign-ups on the dashboard */

export const SIGNUP_STATUS_LABEL = {
  confirmed: "Confirmed",
  requested: "Waiting for approval",
  waitlist: "On the waitlist",
  declined: "Declined",
  cancelled: "Cancelled",
} as const;

export type SignupStatus = keyof typeof SIGNUP_STATUS_LABEL;
export type SignupDecision = "approve" | "decline" | "seat" | "cancel";

/** What a host may do to a sign-up in each state, and where it then stands. */
export const DECISIONS: Record<SignupDecision, { from: readonly SignupStatus[]; to: SignupStatus; takesSeat: boolean }> = {
  approve: { from: ["requested"], to: "confirmed", takesSeat: true },
  decline: { from: ["requested", "waitlist"], to: "declined", takesSeat: false },
  seat: { from: ["waitlist"], to: "confirmed", takesSeat: true },
  cancel: { from: ["confirmed"], to: "cancelled", takesSeat: false },
};

/* ------------------------------------------------------------------ what the set-up screen sends */

const clock = z.union([z.literal(""), z.string().refine(isClock, "Enter a time, such as 8:00 AM.")]);
const date = z.union([z.literal(""), z.string().refine(isDate, "Choose a date.")]);
const itemId = z.string().regex(ID);
const photoInput = z.object({ fileId: uuid, url: z.string().max(300) });

const speakerInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }),
  z.object({ kind: z.literal("hosts") }),
  z.object({ kind: z.literal("chair"), memberId: uuid }),
  z.object({ kind: z.literal("page"), speakerId: uuid, name: line(160) }),
  z.object({ kind: z.literal("partner"), partnerId: itemId, name: line(160), detail: line(160) }),
  z.object({ kind: z.literal("name"), name: line(160).pipe(z.string().min(1, "Enter the speaker's name.")), detail: line(160) }),
]);

export const eventSchema = z.object({
  slug: z
    .string()
    .max(200)
    .transform((value) => value.trim().toLowerCase()),
  slugTyped: z.boolean().default(true),
  name: line(200),
  description: block(600),
  startDate: date,
  endDate: date,
  startTime: clock,
  endTime: clock,
  attend: z.enum(ATTENDS),
  where: line(300),
  audience: z.object({
    allGroups: z.boolean(),
    groupIds: z.array(uuid).max(MAX_GROUPS),
    otherChairs: z.boolean(),
    guests: z.boolean(),
    partnerInvitees: z.boolean(),
  }),
  sessions: z
    .array(
      z.object({
        id: itemId,
        title: line(200).pipe(z.string().min(1, "Give the session a title.")),
        day: z.number().int().min(1).max(MAX_DAYS),
        time: clock,
        about: line(300),
        speaker: speakerInput,
      }),
    )
    .max(MAX_SESSIONS, `An event can have ${MAX_SESSIONS} sessions.`),
  partners: z
    .array(
      z.object({
        id: itemId,
        name: line(160).pipe(z.string().min(1, "Enter the partner's name.")),
        website: line(500),
        logo: z.union([z.null(), photoInput]),
        about: block(400),
        level: z.enum(PARTNER_LEVELS),
        role: z.enum(PARTNER_ROLES),
      }),
    )
    .max(MAX_PARTNERS, `An event can list ${MAX_PARTNERS} partners.`),
  hostMemberIds: z.array(uuid).max(10),
  alsoSendTo: z.array(uuid).max(10),
  signup: z.object({
    mode: z.enum(SIGNUP_MODES),
    limitSeats: z.boolean(),
    seats: z.union([
      z.null(),
      z
        .number("Enter a number of seats.")
        .int("Enter a whole number of seats.")
        .min(1, "Enter 1 seat or more.")
        .max(MAX_SEATS, `Enter ${MAX_SEATS} seats or fewer.`),
    ]),
    waitlist: z.boolean(),
  }),
  sections: z.object({ schedule: z.boolean(), speakers: z.boolean(), partners: z.boolean(), recap: z.boolean() }),
  recap: block(3000),
  recapPhotos: z.array(photoInput).max(MAX_RECAP_PHOTOS, `Keep to ${MAX_RECAP_PHOTOS} photos.`),
});
export type EventInput = z.infer<typeof eventSchema>;

/** A web address as typed, or with https:// put in front. Empty when it cannot be a web address. */
export function websiteLink(raw: string): string {
  const typed = raw.trim();
  if (!typed) return "";
  const withScheme = /^https?:\/\//i.test(typed) ? typed : `https://${typed}`;
  try {
    const url = new URL(withScheme);
    return (url.protocol === "https:" || url.protocol === "http:") && url.hostname.includes(".") ? url.toString() : "";
  } catch {
    return "";
  }
}

/** What must be right before an event is saved, by field. */
export function draftProblems(doc: EventDoc): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!doc.name) errors.name = "Enter the event's name.";
  const slug = pageNameProblem(doc.slug);
  if (slug) errors.slug = doc.slug ? slug : "Enter a short event name for the address, such as leadership-summit.";
  const internal = internalNameProblem(doc.slug);
  if (!slug && internal) errors.slug = internal;
  if (doc.startDate && doc.endDate && doc.endDate < doc.startDate) errors.endDate = "The end date cannot be before the start date.";
  else if (doc.startDate && doc.endDate && dayNumber(doc.endDate) - dayNumber(doc.startDate) + 1 > MAX_DAYS) {
    errors.endDate = `An event can run for ${MAX_DAYS} days or fewer.`;
  }
  if (doc.startTime && doc.endTime && dayCount(doc) === 1 && doc.endTime <= doc.startTime) errors.endTime = "The end time must be after the start time.";
  doc.partners.forEach((partner, index) => {
    if (partner.website && !websiteLink(partner.website)) errors[`partners.${index}.website`] = `Enter ${partner.name}'s website, such as partner.com.`;
  });
  return errors;
}

/** What stops an event that would send its sign-ups to nobody from being published. */
export const NOBODY_GETS_SIGNUPS = "Nobody would get this event's sign-ups. Tick at least one host, or an assistant under Also send sign-ups to.";

/** What must also be right before visitors can see the event. */
export function publishProblems(doc: EventDoc): Record<string, string> {
  const errors = draftProblems(doc);
  if (doc.hostMemberIds.length === 0 && doc.alsoSendTo.length === 0) errors.hosts = NOBODY_GETS_SIGNUPS;
  if (!doc.startDate) errors.startDate = "Choose the event's start date. An event page always shows its date.";
  if (!doc.where) errors.where = "Enter the venue address or Zoom link. An event page always shows where it is.";
  if (doc.signup.limitSeats && doc.signup.seats === null) errors["signup.seats"] = "Enter the number of seats, or switch Limit seats off.";
  const days = dayCount(doc);
  const late = doc.sessions.find((session) => session.day > days);
  if (late) errors.sessions = `${late.title} is on day ${late.day}, but the event runs for ${days} ${days === 1 ? "day" : "days"}. Change its day or the end date.`;
  return errors;
}

/**
 * A page name from the event's name and the month and year it starts:
 * "Leadership Summit" in March 2027 becomes "leadership-summit-march-2027".
 * A name that already says its year is used as it is. An internal Vistage
 * group name or number in the name is left out.
 */
export function suggestSlug(name: string, startDate = ""): string {
  return publicPageName(name) ? suggestAddress(name, startDate) : "event";
}

export function eventPath(slug: string): string {
  return `/events/${slug}`;
}

/** "8:00 AM", or empty. */
export function sessionTime(session: Pick<Session, "time">): string {
  return formatClock(session.time);
}

/* ------------------------------------------------------------------ the sign-up form */

/** "I am a", as drawn. */
export const ATTENDEE_TYPES = ["Vistage member", "Guest", "Partner invitee"] as const;
export type AttendeeType = (typeof ATTENDEE_TYPES)[number];

/** "My group or chair": the last choice, as drawn. */
export const NOT_A_MEMBER = "I am not a member yet";
export const ANOTHER_GROUP = "Another Vistage group";

/** Who may choose what on the form: the types and groups this event offers. */
export type FormChoices = { types: string[]; groups: string[] };

export function formChoices(input: { audience: Audience; partnersOn: boolean; groupNames: string[] }): FormChoices {
  const types: string[] = ["Vistage member"];
  if (input.audience.guests) types.push("Guest");
  if (input.audience.partnerInvitees && input.partnersOn) types.push("Partner invitee");
  return { types, groups: [...input.groupNames, ANOTHER_GROUP, NOT_A_MEMBER] };
}

const CONSENT = "Tick the box to agree to be contacted. We cannot take your sign-up without it.";

/** The check a sign-up must pass. Every field is needed, as drawn. */
export function signupSchema(choices: FormChoices) {
  const needed = (max: number, message: string) => line(max).pipe(z.string().min(1, message));
  const oneOf = (options: string[], message: string) => z.string().refine((value) => options.includes(value), message);
  return z.object({
    name: needed(160, "Enter your full name."),
    email: z.string().min(1, "Enter your email address.").pipe(emailAddress),
    phone: z.string().min(1, "Enter your mobile phone number.").pipe(phoneNumber),
    company: needed(160, "Enter your company."),
    title: needed(160, "Enter your title."),
    attendeeType: oneOf(choices.types, "Choose what describes you."),
    groupName: oneOf(choices.groups, "Choose your group or chair."),
    consent: z.literal("yes", CONSENT),
  });
}
export type SignupRequest = z.infer<ReturnType<typeof signupSchema>>;
