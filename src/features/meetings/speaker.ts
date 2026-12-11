import "server-only";

/**
 * "Meet the speaker" on a group meeting page.
 *
 * Speaker pages are built in the next step. This is the one place that
 * step fills in: return the speaker attached to the meeting and the page
 * draws the section; return null and the section is left out.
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

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function loadMeetingSpeaker(siteId: string, meetingPageId: string): Promise<MeetingSpeaker | null> {
  return null;
}
