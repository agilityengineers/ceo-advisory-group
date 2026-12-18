import "server-only";
import { and, eq } from "drizzle-orm";
import type { Video } from "@/features/front-page/settings";
import { loadFrontPageView, type FrontPageView, type PageLinks } from "@/features/front-page/view";
import { loadPublicMeeting, upcomingMeetings } from "@/features/meetings/store";
import { schema, siteDb } from "@/server/db/client";
import type { SiteFeatures } from "@/server/features";
import { programPdfHref } from "@/server/program-pdfs";
import type { SiteRecord } from "@/server/tenancy/sites";
import { landingFrom, landingVideos, type LandingDoc } from "./rules";
import type { PublicLanding } from "./store";

/**
 * Everything a landing page shows besides the AI's wording, worked out
 * on the server from the site's own data: the program facts with their
 * Explore link and PDF, the chairs, the member videos, the meeting it
 * promotes and where its buttons lead. None of it comes from the AI.
 */

export type LandingProgram = { id: string; name: string; short: string; label: string; who: string; format: string; exploreUrl: string };

/** The meeting a page promotes, as its card shows it. */
export type LandingMeeting = {
  /** "Next Chief Executive group meeting". */
  label: string;
  /** "The next Chief Executive group meeting". */
  sentence: string;
  /** YYYY-MM-DD. */
  date: string;
  /** The venue or Zoom link, only when the meeting page shows its location. */
  where: string;
  /** Guest seats left, or null when the chair gave no number. */
  seatsLeft: number | null;
};

export type LandingView = {
  id: string;
  slug: string;
  doc: LandingDoc;
  front: FrontPageView;
  /** The member videos this visit shows: three or six, dealt from the page's own choice. */
  videos: Video[];
  program: LandingProgram;
  /** Where "Download the program overview (PDF)" leads, or null when the program has no file. */
  pdfHref: string | null;
  meeting: LandingMeeting | null;
  /** Where every "Book a CEO Interview" button goes: the interview form, saying it came from this page. */
  interviewHref: string;
};

/**
 * The meeting to show, as the chair set it: the next published meeting of
 * the page's group type, one meeting chosen by name, or none. A meeting
 * that has taken place, or a meeting page nobody can open, is no meeting.
 */
async function promotedMeeting(site: Pick<SiteRecord, "id" | "timeZone">, features: Pick<SiteFeatures, "isOn">, doc: LandingDoc): Promise<LandingMeeting | null> {
  if (doc.meeting.mode === "none" || !features.isOn("meetings")) return null;
  const upcoming = await upcomingMeetings(site);
  const chosen =
    doc.meeting.mode === "specific"
      ? upcoming.find((meeting) => meeting.id === doc.meeting.meetingId)
      : upcoming.find((meeting) => meeting.programId === doc.programId);
  if (!chosen) return null;
  const meeting = await loadPublicMeeting(site, chosen.slug);
  if (!meeting || meeting.isPast) return null;
  const kind = meeting.program.hasProgram ? `${meeting.program.short} group meeting` : "event";
  return {
    label: `Next ${kind}`,
    sentence: `The next ${kind}`,
    date: meeting.doc.date,
    where: meeting.doc.sections.location ? meeting.doc.where : "",
    seatsLeft: meeting.seatsLeft,
  };
}

async function loadProgram(siteId: string, programId: string): Promise<LandingProgram | null> {
  const rows = await siteDb(siteId, (tx) =>
    tx
      .select()
      .from(schema.programs)
      .where(and(eq(schema.programs.id, programId), eq(schema.programs.hasProgram, true)))
      .limit(1),
  );
  const row = rows[0];
  return row ? { id: row.id, name: row.name, short: row.short, label: row.label, who: row.who, format: row.format, exploreUrl: row.exploreUrl } : null;
}

/** The whole page for one landing page: the published copy for visitors, the draft for the preview. */
export async function loadLandingView(
  site: Pick<SiteRecord, "id" | "name" | "timeZone">,
  features: Pick<SiteFeatures, "isOn">,
  page: PublicLanding,
  links: PageLinks,
): Promise<LandingView | null> {
  const program = await loadProgram(site.id, page.doc.programId);
  if (!program) return null;
  const [{ view, settings }, pdfHref, meeting] = await Promise.all([
    loadFrontPageView(site, "published", links, { articles: false }),
    programPdfHref(site.id, program.id),
    promotedMeeting(site, features, page.doc),
  ]);
  return {
    id: page.id,
    slug: page.slug,
    doc: page.doc,
    front: view,
    videos: landingVideos(settings.videos, page.doc.memberVideos),
    program,
    pdfHref,
    meeting,
    interviewHref: `${links.interview}?from=${landingFrom(page.slug)}`,
  };
}
