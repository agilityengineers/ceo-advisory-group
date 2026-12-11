import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { frontPageMetadata } from "@/features/front-page/metadata";
import { loadFrontPageView, PUBLIC_LINKS } from "@/features/front-page/view";
import { MeetingPage } from "@/features/meetings/MeetingPage";
import { meetingPath } from "@/features/meetings/rules";
import { loadMeetingSpeaker } from "@/features/meetings/speaker";
import { loadPublicMeeting } from "@/features/meetings/store";
import { getSiteFeatures } from "@/server/features";
import { programPdfHref } from "@/server/program-pdfs";
import { findSiteByHost } from "@/server/tenancy/sites";

type Props = { params: Promise<{ host: string; slug: string }> };

/**
 * The page at /meetings/<page name>, or nothing: with Group meeting pages
 * switched off, or a page that has not been published, the address is
 * "not found". Read once for the title and the page.
 */
const find = cache(async (host: string, slug: string) => {
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site) return null;
  const features = await getSiteFeatures(site.id);
  if (!features.isOn("meetings")) return null;
  const meeting = await loadPublicMeeting(site, decodeURIComponent(slug));
  return meeting ? { site, features, meeting } : null;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { host, slug } = await params;
  const found = await find(host, slug);
  if (!found) return { title: "Not found" };
  const { site, meeting } = found;
  const base = await frontPageMetadata(site, meeting.doc.headline);
  const about = meeting.doc.lead.replace(/\s+/g, " ").trim();
  const description = about.length > 160 ? `${about.slice(0, 159).replace(/\s+\S*$/, "")}…` : about || base.description || undefined;
  const path = meetingPath(meeting.slug);
  return {
    ...base,
    description,
    alternates: { canonical: path },
    openGraph: { ...base.openGraph, description, url: path },
    twitter: { ...base.twitter, description },
    // A meeting that has taken place is of no use to someone searching.
    robots: meeting.isPast ? { index: false } : undefined,
  };
}

/** A group meeting page, on the site's address. */
export default async function SiteMeetingPage({ params }: Props) {
  const { host, slug } = await params;
  const found = await find(host, slug);
  if (!found) notFound();
  const { site, features, meeting } = found;
  const [{ view }, pdfHref, speaker] = await Promise.all([
    loadFrontPageView(site, "published", PUBLIC_LINKS, { articles: false }),
    meeting.program.hasProgram ? programPdfHref(site.id, meeting.program.id) : null,
    features.isOn("speakers") ? loadMeetingSpeaker(site.id, meeting.id) : null,
  ]);
  return <MeetingPage view={view} meeting={meeting} timeZone={site.timeZone} pdfHref={pdfHref} speaker={speaker} />;
}
