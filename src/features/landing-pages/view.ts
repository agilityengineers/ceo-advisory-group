import "server-only";
import { and, eq } from "drizzle-orm";
import { loadArticles } from "@/features/front-page/articles";
import type { FeedArticle } from "@/features/front-page/feed-parser";
import type { Video } from "@/features/front-page/settings";
import { loadFrontPageView, type FrontPageView, type PageLinks, type ViewChair } from "@/features/front-page/view";
import { groupChairsOf } from "@/features/groups/public";
import { loadPublicGroupFor } from "@/features/groups/store";
import type { MeetingSpeaker } from "@/features/meetings/speaker";
import { schema, siteDb } from "@/server/db/client";
import type { SiteFeatures } from "@/server/features";
import { programPdfHref } from "@/server/program-pdfs";
import type { SiteRecord } from "@/server/tenancy/sites";
import { loadPromoted, noteStamp } from "./meeting";
import { ARTICLE_COUNT, arrangeChairs, landingFrom, landingVideos, noteIsCurrent, type ChairLook, type LandingDoc } from "./rules";
import type { PublicLanding } from "./store";

/**
 * Everything a landing page shows besides the AI's wording, worked out
 * on the server from the site's own data: the program facts with their
 * Explore link and PDF, the chairs, the member videos, the meeting it
 * promotes with its speaker, and where its buttons lead. None of it comes
 * from the AI, and all of it is read as the page is read, so it is always
 * what the meeting and speaker pages say now.
 */

export type LandingProgram = { id: string; name: string; short: string; label: string; who: string; format: string; exploreUrl: string };

/** The meeting a page promotes, as its card shows it. */
export type LandingMeeting = {
  /** "Next Chief Executive group meeting". */
  label: string;
  /** "The next Chief Executive group meeting". */
  sentence: string;
  /** "At the next Chief Executive group meeting": the heading of the meeting's own section. */
  heading: string;
  /** YYYY-MM-DD. */
  date: string;
  /** The venue or Zoom link, only when the meeting page shows its location. */
  where: string;
  /** Guest seats left, or null when the chair gave no number. */
  seatsLeft: number | null;
  /**
   * The speaker attached to this meeting, as their speaker page states it
   * now, or null when there is none to show. `href` is their page.
   */
  speaker: MeetingSpeaker | null;
  /**
   * The meeting wording, or empty: none was written, or it was written
   * for another meeting, or for a speaker and talk this meeting no longer
   * has. Old wording is never shown beside new facts.
   */
  note: string;
};

export type LandingView = {
  id: string;
  slug: string;
  doc: LandingDoc;
  front: FrontPageView;
  /** The member videos this visit shows: three or six, dealt from the page's own choice. */
  videos: Video[];
  /**
   * The chairs the page features, in the order its chair chose, each with
   * where their name and photo lead. Read from their profiles as the page
   * is read. Empty when the page hides them all.
   */
  chairs: ViewChair[];
  /** Every chair the site shows, in the page's order: who a CEO interview is with, and whose phone number leads. */
  hosts: ViewChair[];
  /** How two chairs are shown. */
  look: ChairLook;
  /** The latest posts from the page's feed, newest first. Empty with the section off, or nothing to show. */
  articles: FeedArticle[];
  /** Feeds whose kept copy has gone stale: the page that sent this asks them again afterwards. */
  staleFeeds: string[];
  program: LandingProgram;
  /** Where "Download the program overview (PDF)" leads, or null when the program has no file. */
  pdfHref: string | null;
  meeting: LandingMeeting | null;
  /** Where every "Book a CEO Interview" button goes: the interview form, saying it came from this page. */
  interviewHref: string;
};

/** The meeting to show, as the chair set it (see `loadPromoted`), with its speaker and the wording written for it. */
async function promotedMeeting(
  site: Pick<SiteRecord, "id" | "timeZone">,
  features: Pick<SiteFeatures, "isOn">,
  doc: LandingDoc,
  links: PageLinks,
): Promise<{ meeting: LandingMeeting; groupId: string | null } | null> {
  const promoted = await loadPromoted(site, features, doc);
  if (!promoted) return null;
  const { meeting, kind, speaker } = promoted;
  return {
    groupId: meeting.group?.id ?? null,
    meeting: {
      label: `Next ${kind}`,
      sentence: `The next ${kind}`,
      heading: `At the next ${kind}`,
      date: meeting.doc.date,
      where: meeting.doc.sections.location ? meeting.doc.where : "",
      seatsLeft: meeting.seatsLeft,
      // A speaker's page lives on the site itself: the preview, shown elsewhere, links there.
      speaker: speaker ? { ...speaker, href: `${links.siteOrigin ?? ""}${speaker.href}` } : null,
      note: noteIsCurrent(doc.noteFor, noteStamp(promoted)) ? doc.copy.meetingNote : "",
    },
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
  const [{ view, settings }, pdfHref, promoted] = await Promise.all([
    loadFrontPageView(site, "published", links, { articles: false }),
    programPdfHref(site.id, program.id),
    promotedMeeting(site, features, page.doc, links),
  ]);
  // The chairs the page can show are the ones who lead its meeting's group, whatever the front page's setting.
  const group = await loadPublicGroupFor(site.id, { programId: page.doc.programId, groupId: promoted?.groupId });
  const meeting = promoted?.meeting ?? null;
  const chairs = arrangeChairs(groupChairsOf(view.everyChair, group), page.doc.chairs);
  // The page's own feed, or the feeds the front page reads. What they say is text from outside: the page prints it as plain text.
  const { articles: choice } = page.doc;
  const feeds = !choice.on ? [] : choice.source === "own" ? (choice.url ? [{ url: choice.url }] : []) : settings.feeds;
  const posts = feeds.length > 0 ? await loadArticles(site.id, feeds, ARTICLE_COUNT) : { articles: [], stale: [] };
  return {
    id: page.id,
    slug: page.slug,
    doc: page.doc,
    front: view,
    videos: landingVideos(settings.videos, page.doc.memberVideos),
    chairs: chairs.shown,
    hosts: chairs.all,
    look: page.doc.chairs.look,
    articles: posts.articles,
    staleFeeds: posts.stale,
    program,
    pdfHref,
    meeting,
    interviewHref: `${links.interview}?from=${landingFrom(page.slug)}`,
  };
}
