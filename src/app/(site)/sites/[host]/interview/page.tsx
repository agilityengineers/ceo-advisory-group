import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { frontPageMetadata } from "@/features/front-page/metadata";
import { bookingLink, InterviewPage } from "@/features/front-page/templates/pages";
import { loadFrontPageView, PUBLIC_LINKS } from "@/features/front-page/view";
import { InterviewFormPage } from "@/features/interview/InterviewFormPage";
import { INTERVIEW, interviewSource, webAddress } from "@/features/interview/rules";
import { getSiteFeatures } from "@/server/features";
import { findSiteByHost } from "@/server/tenancy/sites";

type Props = { params: Promise<{ host: string }>; searchParams: Promise<{ from?: string | string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { host } = await params;
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site) return { title: "Not found" };
  return { ...(await frontPageMetadata(site, INTERVIEW.heading)), robots: { index: false } };
}

/**
 * Every "Book a CEO Interview" button leads here: a short form framed as
 * an information exchange, whose goal is a 15-minute call. Sending it
 * puts the visitor on the Guests & leads board and hands them on to the
 * chair's booking link.
 *
 * With Guests & leads switched off there is no board to land on, so the
 * visitor goes straight to the booking link, or is shown the number to call.
 */
export default async function SiteInterviewPage({ params, searchParams }: Props) {
  const { host } = await params;
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site) notFound();
  const [{ view }, features] = await Promise.all([
    loadFrontPageView(site, "published", PUBLIC_LINKS, { articles: false }),
    getSiteFeatures(site.id),
  ]);
  if (!features.isOn("leads")) {
    const booking = webAddress(bookingLink(view) ?? "");
    if (booking) redirect(booking);
    return <InterviewPage view={view} />;
  }
  const from = (await searchParams).from;
  return <InterviewFormPage view={view} from={interviewSource(typeof from === "string" ? from : null).from} />;
}
