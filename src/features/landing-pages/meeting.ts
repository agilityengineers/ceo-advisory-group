import "server-only";
import { ATTEND_LABEL } from "@/features/meetings/rules";
import { loadMeetingSpeaker, type MeetingSpeaker } from "@/features/meetings/speaker";
import { loadPublicMeeting, upcomingMeetings, type PublicMeeting, type UpcomingMeeting } from "@/features/meetings/store";
import { formatDay } from "@/features/time/zones";
import type { SiteFeatures } from "@/server/features";
import type { SiteRecord } from "@/server/tenancy/sites";
import type { MeetingFacts } from "./prompt";
import { speakerKey, type LandingDoc, type NoteFor } from "./rules";

/**
 * The meeting a landing page promotes, read from the site's own meeting
 * and speaker pages each time it is asked for. Nothing here is kept with
 * the landing page, so a new date, a new speaker or a speaker taken off
 * shows on the page at once.
 *
 * One place works it out for the public page, for what the AI is told
 * when it drafts, and for the dashboard's "is the meeting wording still
 * right" check, so the three can never disagree.
 */

type Site = Pick<SiteRecord, "id" | "timeZone">;
type Features = Pick<SiteFeatures, "isOn">;

export type Promoted = {
  meeting: PublicMeeting;
  /** "Chief Executive group meeting", or "event" for a meeting type of the chair's own. */
  kind: string;
  /**
   * The published speaker attached to the meeting, or null: nobody is
   * attached, the speaker's page is not published, Speaker pages is
   * switched off, or the meeting page hides its speaker.
   */
  speaker: MeetingSpeaker | null;
};

/** Which meeting a page asks for: by its group type, or one by name. */
export type MeetingChoice = Pick<LandingDoc, "meeting" | "programId">;

/**
 * The meeting to promote, as the chair set it: the next published meeting
 * of the page's group type, one meeting chosen by name, or none. A meeting
 * that has taken place, or a meeting page nobody can open, is no meeting.
 * `upcoming` lets a caller that asks for several pages read the list once.
 */
export async function loadPromoted(site: Site, features: Features, choice: MeetingChoice, upcoming?: UpcomingMeeting[]): Promise<Promoted | null> {
  if (choice.meeting.mode === "none" || !features.isOn("meetings")) return null;
  const coming = upcoming ?? (await upcomingMeetings(site));
  const chosen =
    choice.meeting.mode === "specific" ? coming.find((meeting) => meeting.id === choice.meeting.meetingId) : coming.find((meeting) => meeting.programId === choice.programId);
  if (!chosen) return null;
  const meeting = await loadPublicMeeting(site, chosen.slug);
  if (!meeting || meeting.isPast) return null;
  const speaker = features.isOn("speakers") && meeting.doc.sections.speaker ? await loadMeetingSpeaker(site, meeting.id) : null;
  return { meeting, kind: meeting.program.hasProgram ? `${meeting.program.short} group meeting` : "event", speaker };
}

/** What the AI is told about the meeting. Never its place or its seats: the page prints those itself. */
export function meetingFacts(promoted: Promoted | null): MeetingFacts | null {
  if (!promoted) return null;
  const { meeting, speaker } = promoted;
  const { doc } = meeting;
  return {
    kind: meeting.program.hasProgram ? promoted.kind : doc.headline.trim() || "event",
    day: formatDay(doc.date),
    attend: ATTEND_LABEL[doc.attend],
    agenda: doc.sections.agenda ? doc.agenda.map((item) => item.text.trim()).filter(Boolean) : [],
    speaker: speaker ? { name: speaker.name, role: speaker.role, talkTitle: speaker.talkTitle, summary: speaker.summary } : null,
  };
}

/** The meeting and its speaker as the small record the meeting wording is checked against. */
export function noteStamp(promoted: Promoted | null): NoteFor | null {
  return promoted ? { meetingId: promoted.meeting.id, speaker: speakerKey(promoted.speaker) } : null;
}

/** What the review screen says about the meeting a page would promote. */
export type PromotedInfo = {
  stamp: NoteFor;
  /** "Chief Executive group meeting · Friday, January 8, 2027". */
  label: string;
  /** "Dana Reyes, Pricing with confidence", or empty when the meeting has no speaker to show. */
  speaker: string;
};

function infoOf(promoted: Promoted): PromotedInfo {
  const { meeting, speaker } = promoted;
  const kind = promoted.kind.charAt(0).toUpperCase() + promoted.kind.slice(1);
  return {
    stamp: noteStamp(promoted)!,
    label: [kind, formatDay(meeting.doc.date)].filter(Boolean).join(" · "),
    speaker: speaker ? [speaker.name, speaker.talkTitle].filter(Boolean).join(", ") : "",
  };
}

/**
 * Every meeting the review screen could switch a page to, so it can show
 * the right one as the chair changes "Meeting to promote" without asking
 * the server again: "next" for the page's group type, and each upcoming
 * meeting by its id.
 */
export async function loadPromotedChoices(site: Site, features: Features, programId: string): Promise<Record<string, PromotedInfo>> {
  if (!features.isOn("meetings")) return {};
  const upcoming = await upcomingMeetings(site);
  const out: Record<string, PromotedInfo> = {};
  const next = await loadPromoted(site, features, { programId, meeting: { mode: "next", meetingId: "" } }, upcoming);
  if (next) out.next = infoOf(next);
  // Every meeting the "Which meeting" list offers, however many: a choice with no entry would read as "no meeting".
  for (const meeting of upcoming) {
    const promoted = next && next.meeting.id === meeting.id ? next : await loadPromoted(site, features, { programId, meeting: { mode: "specific", meetingId: meeting.id } }, upcoming);
    if (promoted) out[meeting.id] = infoOf(promoted);
  }
  return out;
}
