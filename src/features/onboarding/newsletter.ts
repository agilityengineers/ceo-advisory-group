import { z } from "zod";
import { joinName, MAX_GROUPS, splitName } from "@/features/chair-page/rules";
import { isClock, isDate, isTimeZone } from "@/features/time/zones";
import { CADENCES, ORDINALS, venueLine, WEEKDAYS, type UsualMeeting } from "./rules";

/**
 * Get started and Insta Newsletter: one set of answers, said both ways.
 *
 * A Vistage Chair answers a set-up questionnaire in Insta Newsletter, and
 * Get started asks the same first three steps on purpose, so that a chair
 * never types them twice. This file is the translation and nothing else:
 * what this platform knows, written under the answer keys that
 * questionnaire uses (`toNewsletterAnswers`), and a newsletter set-up read
 * back into what Get started asks (`fromNewsletterAnswers`).
 *
 * Nothing here talks to Insta Newsletter. Its public API cannot read or
 * save set-up answers yet, so there is nothing to carry them. When there
 * is, it only has to carry what these two functions give and take.
 *
 * What holds for everything sent:
 *
 * - Only what this platform really knows is sent. A key with no answer is
 *   left out, never sent empty.
 * - Every value is written the way Insta Newsletter keeps it after its own
 *   checks (`shared/personas/answers.ts` in its repository): an email in
 *   lower case, a link written out in full, a time as HH:MM, a choice by
 *   its stored value.
 * - The map is a part of a chair's answers, not all of them. Insta
 *   Newsletter saves a step by replacing every answer of that step, so
 *   whatever carries this map must lay it over the stored answers key by
 *   key, and each group over its stored item by id. Saved as whole steps
 *   it would clear what only the newsletter asks: a group's member count,
 *   its industries, the chair's display name.
 *
 * - A group keeps one id for life. One made here is named from this
 *   platform's own id (`newsletterGroupId`). One that began in Insta
 *   Newsletter has an id of its own there: whatever brings such a group
 *   here must keep that id beside the group and send it back unchanged,
 *   or the newsletter will take the group for a new one.
 *
 * `tests/unit/newsletter.test.ts` holds a copy of the questionnaire facts
 * this file depends on. When the Chair questionnaire changes, that copy,
 * this file and NEWSLETTER_SEED_VERSION are brought up to date together.
 *
 * No server imports here on purpose: a server module and the tests read it.
 */

/** Which questionnaire this translation was written against, and at which version of it. */
export const NEWSLETTER_PERSONA = "vistage_chair";
export const NEWSLETTER_SEED_VERSION = 8;

/**
 * Every answer key this file writes, in the questionnaire's order. A key
 * inside a list is written with the list's key in front: `groups.name` is
 * the `name` of each item of `groups`.
 */
export const NEWSLETTER_KEYS = [
  // About you
  "full_name",
  "email",
  "mobile_phone",
  "headshot",
  "linkedin_url",
  "website_url",
  "bio",
  // Your group(s)
  "groups",
  "groups.id",
  "groups.name",
  "groups.type",
  "groups.city",
  "groups.state",
  // Meeting logistics
  "cadence",
  "recurrence_ordinal",
  "recurrence_weekday",
  "recurrence_note",
  "start_time",
  "end_time",
  "timezone",
  "venue_name",
  "venue_address",
  "upcoming_speakers",
  "upcoming_speakers.date",
  "upcoming_speakers.name",
  "upcoming_speakers.topic",
  "upcoming_speakers.start_time",
  "upcoming_speakers.end_time",
  "upcoming_speakers.venue",
  "upcoming_speakers.venue_address",
  "upcoming_speakers.group",
  // Audience and growth
  "guest_link",
  // Newsletter preferences
  "footer_phone",
  "footer_email",
  "footer_linkedin",
  "footer_booking_link",
] as const;

/* ------------------------------------------------------------------ what this platform knows */

/**
 * One chair's set-up as plain values, read from where each one lives: the
 * chair's profile, their site, their groups, their meeting pages and how
 * they said the group usually meets.
 *
 * Insta Newsletter prints a meeting's venue for every reader. Here a
 * meeting's location stays off its page until the chair switches Location
 * on, so whoever fills this in decides whether the usual venue and each
 * meeting's `where` are theirs to send. An empty value is left out.
 */
export type ChairSetup = {
  profile: {
    firstName: string;
    lastName: string;
    phone: string;
    publicEmail: string;
    /** "Atlanta, GA", or however the chair wrote it. */
    cityState: string;
    linkedinUrl: string;
    bookingUrl: string;
    shortBio: string;
    /** The photo's full https address, or null. */
    photoUrl: string | null;
  };
  /** The chair's site, such as "https://nora.ceo-advisory-group.com". */
  siteOrigin: string;
  /** The site's zone, such as "America/Chicago". */
  timeZone: string;
  usual: UsualMeeting;
  groups: {
    /** The group's id on this platform. */
    id: string;
    /**
     * The group as Insta Newsletter names it: Vistage's own name or number
     * ("CE 4417"), the group's internal name here. Insta Newsletter is the
     * chair's own tool, not a page visitors see.
     */
    name: string;
    /** One of ce, sb, ta, ke, al, el or vi, or null for a type the chair typed. */
    programId: string | null;
    customType: string;
  }[];
  /** The meetings still to come, soonest first. */
  meetings: {
    /** YYYY-MM-DD. */
    date: string;
    /** HH:MM, or empty. */
    startTime: string;
    endTime: string;
    /** The meeting's place as its page holds it, or empty. */
    where: string;
    /** The meeting's type: a program, or "custom". */
    programId: string;
    published: boolean;
    /** The page on the chair's site, such as "/meetings/chief-executive-2027-03-09". */
    path: string;
    /**
     * The group this meeting was set up for, by this platform's id, when
     * that is known (Get started keeps it for the pages it drafted). Left
     * out, the meeting is every group's of its type, as it is here.
     */
    groupId?: string;
    speakerName?: string;
    speakerTopic?: string;
  }[];
};

/* ------------------------------------------------------------------ Insta Newsletter's limits */

// From the Chair questionnaire: the longest bio and address it takes, and how many groups and meetings.
const BIO_MAX = 600;
const ADDRESS_MAX = 300;
const GROUPS_MAX = 6;
const MEETINGS_MAX = 48;

/** The id of one item of a list, as Insta Newsletter accepts one. */
const ITEM_ID = /^[a-z0-9]{6,24}$/;
/** What Insta Newsletter takes for an email address. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A group's type there, by the program it follows here. Vistage Inside and a typed type are "Other". */
const GROUP_TYPE = new Map([
  ["ce", "CE"],
  ["ke", "KE"],
  ["sb", "SB"],
  ["ta", "TA"],
  ["el", "EL"],
  ["al", "AL"],
]);
const OTHER_TYPE = "other";
const PROGRAM_OF_TYPE = new Map([...GROUP_TYPE].map(([programId, type]) => [type, programId]));

/** The meeting type a group's pages are made for: its program, or "Custom event" for a typed type. */
const meetingTypeOf = (group: { programId: string | null }) => group.programId ?? "custom";

/* ------------------------------------------------------------------ one value at a time */

/** Text as Insta Newsletter keeps it: trimmed. Empty when there is nothing to say. */
const said = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

const oneOf = <T extends string>(value: unknown, allowed: readonly T[]): T | "" => allowed.find((item) => item === value) ?? "";

/** Sets a key only when there is an answer: a missing key says "not known", an empty one would say "cleared". */
function put(target: Record<string, unknown>, key: string, value: string | null): void {
  if (value) target[key] = value;
}

/** An email address in lower case, or null for anything Insta Newsletter would refuse. */
function emailAddress(value: unknown): string | null {
  const text = said(value).toLowerCase();
  return EMAIL.test(text) ? text : null;
}

/**
 * A link as Insta Newsletter keeps one: http or https, a host with a dot
 * in it, written out in full. Null for anything else.
 *
 * Insta Newsletter would also put https:// in front of a bare host. That
 * is not done here: a photo's path on this site ("/files/a.b/me.jpg")
 * would come out as a link to another host. A link with a name and
 * password in it is refused as well: that is not ours to pass on.
 */
function webAddress(value: unknown): string | null {
  const text = said(value);
  if (!text) return null;
  try {
    const url = new URL(text);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (!url.hostname.includes(".") && url.hostname !== "localhost") return null;
    if (url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** A time as HH:MM ("9:00" reads as "09:00"), or empty for anything that is not a time of day. */
function clock(value: unknown): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(said(value));
  if (!match) return "";
  const time = `${match[1].padStart(2, "0")}:${match[2]}`;
  return isClock(time) ? time : "";
}

/** Text held to a length by stopping after the last whole word that fits. */
function cutAtWord(text: string, max: number): string {
  if (text.length <= max) return text;
  // One character past the limit shows whether the limit falls between two words.
  const head = text.slice(0, max + 1);
  const space = head.search(/\s\S*$/);
  // One word longer than the limit is cut where it must be, never through the middle of a character.
  const kept = space > 0 ? head.slice(0, space) : text.slice(0, max).replace(/[\uD800-\uDBFF]$/, "");
  return kept.replace(/[\s,;:]+$/, "");
}

/** Text held to a length by stopping after the last whole sentence that fits, or failing that the last whole word. */
function cutAtSentence(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max + 1);
  let end = 0;
  // A sentence ends at a full stop, question mark or exclamation mark, and any closing quote or bracket, before a space.
  for (const match of head.matchAll(/[.!?]["')\]\u201d\u2019]*(?=\s)/g)) end = (match.index ?? 0) + match[0].length;
  return end > 0 ? text.slice(0, end) : cutAtWord(text, max);
}

/** "Atlanta, GA" as a city and a state. Null for anything not written exactly that way. */
function cityAndState(value: string): { city: string; state: string } | null {
  const match = /^([^,]+),\s*([A-Za-z]{2})$/.exec(value.trim());
  const city = match?.[1].trim();
  return match && city ? { city, state: match[2].toUpperCase() } : null;
}

/* ------------------------------------------------------------------ from here to Insta Newsletter */

/**
 * A group's id as Insta Newsletter keeps one: the first 24 of the 32
 * characters of this platform's id, without the hyphens, in lower case.
 * Always the same for the same group, so a newsletter written for a group
 * still finds it after the group is renamed or the list is sent again.
 */
export function newsletterGroupId(uuid: string): string {
  return uuid
    .toLowerCase()
    .replace(/[^0-9a-f]/g, "")
    .slice(0, 24);
}

/** The site's own address without a path ("https://nora.ceo-advisory-group.com"), or null. */
function originOf(siteOrigin: string): string | null {
  const address = webAddress(siteOrigin);
  return address ? new URL(address).origin : null;
}

/** A page of the chair's site as a full address. The path starts with one slash, so it cannot name another host. */
function pageAddress(origin: string | null, path: string): string | null {
  return origin && /^\/[^/\\]/.test(path) ? webAddress(`${origin}${path}`) : null;
}

/**
 * A meeting's own times, when they are not the usual ones.
 *
 * Insta Newsletter reads the two as a pair: a start of its own replaces
 * the usual start and end together. So a meeting that differs in either
 * is sent with both, and one with a start and no end is sent with its
 * start alone, which reads there as "no end time". A meeting with no
 * start of its own has nothing to send: the usual stands.
 */
function ownTimes(meeting: { startTime: string; endTime: string }, usual: { start: string; end: string }): Record<string, string> {
  const start = clock(meeting.startTime);
  const end = clock(meeting.endTime);
  if (!start || (start === usual.start && end === usual.end)) return {};
  return end ? { start_time: start, end_time: end } : { start_time: start };
}

/**
 * A meeting's own place, when it is not the usual one.
 *
 * A meeting page keeps its place as one line, "Venue, address", and Insta
 * Newsletter keeps a name and an address, reading the address only when
 * there is a name. So the line is split where `venueLine` joins it, at
 * the first comma, and a line with no comma is the venue alone.
 */
function ownPlace(where: string, usualPlace: string): Record<string, string> {
  const line = where.trim();
  if (!line || line === usualPlace) return {};
  const comma = line.indexOf(",");
  const venue = comma < 0 ? line : line.slice(0, comma).trim();
  const address = comma < 0 ? "" : cutAtWord(line.slice(comma + 1).trim(), ADDRESS_MAX);
  if (!venue) return { venue: line };
  return address ? { venue, venue_address: address } : { venue };
}

/**
 * A chair's set-up as Insta Newsletter's Chair questionnaire stores its
 * answers: one key per question, a list of groups and a list of meetings.
 * See the top of this file for what is sent and what is left out.
 */
export function toNewsletterAnswers(setup: ChairSetup): Record<string, unknown> {
  const answers: Record<string, unknown> = {};
  const { profile, usual } = setup;
  const origin = originOf(setup.siteOrigin);
  const email = emailAddress(profile.publicEmail);
  const phone = said(profile.phone);
  const linkedin = webAddress(profile.linkedinUrl);

  // About you.
  put(answers, "full_name", joinName(profile.firstName, profile.lastName));
  put(answers, "email", email);
  put(answers, "mobile_phone", phone);
  put(answers, "headshot", webAddress(profile.photoUrl));
  put(answers, "linkedin_url", linkedin);
  put(answers, "website_url", origin ? `${origin}/` : null);
  // A bio may be 1,000 characters here and 600 there.
  put(answers, "bio", cutAtSentence(said(profile.shortBio), BIO_MAX));

  // Your group(s). A chair has one city here, so every group is in it. Insta Newsletter takes six groups.
  const place = cityAndState(profile.cityState);
  const groups = setup.groups.slice(0, GROUPS_MAX).map((group) => {
    const id = newsletterGroupId(group.id);
    return { id: ITEM_ID.test(id) ? id : null, meetingType: meetingTypeOf(group), name: said(group.name), type: GROUP_TYPE.get(group.programId ?? "") ?? OTHER_TYPE };
  });
  if (groups.length > 0) {
    answers.groups = groups.map((group) => {
      const item: Record<string, unknown> = {};
      put(item, "id", group.id);
      put(item, "name", group.name);
      item.type = group.type;
      if (place) Object.assign(item, place);
      return item;
    });
  }

  // Meeting logistics. As there, a week and a day belong to a monthly group and a note to "Other".
  const cadence = oneOf(usual.cadence, CADENCES);
  const usualTimes = { start: clock(usual.startTime), end: clock(usual.endTime) };
  const timeZone = said(setup.timeZone);
  put(answers, "cadence", cadence);
  if (cadence === "monthly") {
    put(answers, "recurrence_ordinal", oneOf(usual.ordinal, ORDINALS));
    put(answers, "recurrence_weekday", oneOf(usual.weekday, WEEKDAYS));
  }
  if (cadence === "other") put(answers, "recurrence_note", said(usual.note));
  put(answers, "start_time", usualTimes.start);
  put(answers, "end_time", usualTimes.end);
  put(answers, "timezone", isTimeZone(timeZone) ? timeZone : null);
  put(answers, "venue_name", said(usual.venueName));
  put(answers, "venue_address", cutAtWord(said(usual.venueAddress), ADDRESS_MAX));

  // Every meeting still to come, soonest first, as Insta Newsletter keeps the list. It takes 48.
  const meetings = setup.meetings.filter((meeting) => isDate(meeting.date)).sort((a, b) => a.date.localeCompare(b.date));
  const usualPlace = venueLine(usual);
  const upcoming = meetings
    .flatMap((meeting) => {
      const item: Record<string, unknown> = { date: meeting.date };
      put(item, "name", said(meeting.speakerName));
      put(item, "topic", said(meeting.speakerTopic));
      Object.assign(item, ownTimes(meeting, usualTimes), ownPlace(meeting.where, usualPlace));
      // Whose meeting it is. Here a meeting page belongs to a type, so every group of that type has it; there a
      // meeting names one group, or none for all of them. So: the group it was set up for, when that is known and
      // was sent; else one entry for each sent group of its type, so that none of their newsletters goes without;
      // else no group at all. Only a group that was sent can be named: a meeting naming a group Insta Newsletter
      // does not hold is left out of every newsletter.
      const own = meeting.groupId ? newsletterGroupId(meeting.groupId) : "";
      const named = groups.some((group) => group.id === own) ? [own] : groups.flatMap((group) => (group.id && group.meetingType === meeting.programId ? [group.id] : []));
      return named.length > 0 ? named.map((group) => ({ ...item, group })) : [item];
    })
    .slice(0, MEETINGS_MAX);
  if (upcoming.length > 0) answers.upcoming_speakers = upcoming;

  // Audience and growth. A guest asks for a seat on the soonest meeting page visitors can open.
  const guestLinks = meetings.filter((meeting) => meeting.published).map((meeting) => pageAddress(origin, meeting.path));
  put(answers, "guest_link", guestLinks.find(Boolean) ?? null);

  // Newsletter preferences: the footer says how to reach the chair.
  put(answers, "footer_phone", phone);
  put(answers, "footer_email", email);
  put(answers, "footer_linkedin", linkedin);
  put(answers, "footer_booking_link", webAddress(profile.bookingUrl));

  return answers;
}

/* ------------------------------------------------------------------ from Insta Newsletter to here */

/**
 * What a chair's newsletter set-up says to Get started, held to this
 * platform's own rules. Empty means "not said there".
 */
export type NewsletterPrefill = {
  firstName: string;
  lastName: string;
  phone: string;
  publicEmail: string;
  linkedinUrl: string;
  bookingUrl: string;
  shortBio: string;
  /** "Atlanta, GA", from the first group there: a chair has one city here. */
  cityState: string;
  /** A zone this platform knows, or empty. */
  timeZone: string;
  usual: UsualMeeting;
  groups: {
    /** The group's id in Insta Newsletter, or empty for a group saved there before it had one. */
    newsletterId: string;
    name: string;
    /** This platform's program for the group's type, or null for "Other". Insta Newsletter keeps no typed type. */
    programId: string | null;
    customType: string;
  }[];
  /** Every dated meeting there, past ones too, soonest first. A group is named only when it is one of `groups`. */
  meetings: { date: string; groupNewsletterId: string | null }[];
};

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const record = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {});
const records = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter(isRecord) : []);

/** One line of text, held to the length its field takes here. */
const line = (value: unknown, max: number): string => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** A link this platform's profile would take, or empty. */
function link(value: unknown): string {
  const address = webAddress(value);
  return address && address.length <= 500 ? address : "";
}

/** An email address this platform's profile would take, or empty. */
function publicEmail(value: unknown): string {
  const address = emailAddress(value);
  return address && address.length <= 254 && z.email().safeParse(address).success ? address : "";
}

/**
 * Reads a chair's Insta Newsletter answers for Get started to start from.
 *
 * The answers are another system's: a value of the wrong kind, a missing
 * key or a choice this platform does not know reads as "not said", and
 * nothing here throws. What the chair wrote under About you is read
 * first, and what they wrote for the newsletter's footer stands in when
 * that is empty.
 */
export function fromNewsletterAnswers(answers: unknown): NewsletterPrefill {
  const doc = record(answers);
  const fullName = splitName(said(doc.full_name));
  const cadence = oneOf(doc.cadence, CADENCES);
  const listed = records(doc.groups);

  const groups = listed
    .flatMap((item) => {
      // A group is its name here: one without a name cannot be saved, so it is not offered.
      const name = line(item.name, 120);
      const id = said(item.id);
      const programId = typeof item.type === "string" ? (PROGRAM_OF_TYPE.get(item.type) ?? null) : null;
      return name ? [{ newsletterId: ITEM_ID.test(id) ? id : "", name, programId, customType: "" }] : [];
    })
    .slice(0, MAX_GROUPS);
  const known = new Set(groups.map((group) => group.newsletterId).filter(Boolean));

  const meetings = records(doc.upcoming_speakers)
    .flatMap((item) => {
      const date = said(item.date);
      const group = said(item.group);
      return isDate(date) ? [{ date, groupNewsletterId: known.has(group) ? group : null }] : [];
    })
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, MEETINGS_MAX);

  const first = listed[0] ?? {};
  const timeZone = said(doc.timezone);
  return {
    firstName: fullName.firstName.slice(0, 80),
    lastName: fullName.lastName.slice(0, 80),
    phone: line(doc.mobile_phone, 40) || line(doc.footer_phone, 40),
    publicEmail: publicEmail(doc.email) || publicEmail(doc.footer_email),
    linkedinUrl: link(doc.linkedin_url) || link(doc.footer_linkedin),
    bookingUrl: link(doc.footer_booking_link),
    shortBio: said(doc.bio).slice(0, 1000),
    cityState: [line(first.city, 120), line(first.state, 120)].filter(Boolean).join(", ").slice(0, 120),
    timeZone: isTimeZone(timeZone) ? timeZone : "",
    // The usual meeting as Get started stores it: a week and a day only for a monthly group, a note only for "Other".
    usual: {
      cadence,
      ordinal: cadence === "monthly" ? oneOf(doc.recurrence_ordinal, ORDINALS) : "",
      weekday: cadence === "monthly" ? oneOf(doc.recurrence_weekday, WEEKDAYS) : "",
      note: cadence === "other" ? line(doc.recurrence_note, 160) : "",
      startTime: clock(doc.start_time),
      endTime: clock(doc.end_time),
      venueName: line(doc.venue_name, 120),
      venueAddress: line(doc.venue_address, 300),
    },
    groups,
    meetings,
  };
}
