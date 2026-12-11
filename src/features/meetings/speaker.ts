import "server-only";
import { speakerForMeeting } from "@/features/speakers/store";

/**
 * "Meet the speaker" on a group meeting page: the published speaker page
 * attached to this meeting (under Speakers, Attached to), with the talk
 * chosen for it. Null leaves the section out: no speaker attached, the
 * speaker's page is not published, or it has been taken down after the
 * meeting. The caller checks that Speaker pages is switched on.
 */

export type MeetingSpeaker = {
  name: string;
  /** "Title, company". */
  role: string;
  talkTitle: string;
  /** One or two lines on what the speaker will cover and why it matters to this group. */
  summary: string;
  photoUrl: string | null;
  /** The speaker's page on this site. */
  href: string;
};

export async function loadMeetingSpeaker(site: { id: string; timeZone: string }, meetingPageId: string): Promise<MeetingSpeaker | null> {
  return speakerForMeeting(site, meetingPageId);
}
