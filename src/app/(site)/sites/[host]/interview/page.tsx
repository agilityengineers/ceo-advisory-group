import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { frontPageMetadata } from "@/features/front-page/metadata";
import { bookingLink, InterviewPage } from "@/features/front-page/templates/pages";
import { loadFrontPageView, PUBLIC_LINKS } from "@/features/front-page/view";
import { findSiteByHost } from "@/server/tenancy/sites";

type Props = { params: Promise<{ host: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { host } = await params;
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site) return { title: "Not found" };
  return { ...(await frontPageMetadata(site, "Book a CEO Interview")), robots: { index: false } };
}

/**
 * Every "Book a CEO Interview" button leads here. For now the visitor is
 * sent on to the chair's booking link, or shown the number to call. The
 * interview form replaces this page when group meeting pages are built.
 */
export default async function SiteInterviewPage({ params }: Props) {
  const { host } = await params;
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site) notFound();
  const { view } = await loadFrontPageView(site, "published", PUBLIC_LINKS, { articles: false });
  const booking = bookingLink(view);
  if (booking) redirect(booking);
  return <InterviewPage view={view} />;
}
