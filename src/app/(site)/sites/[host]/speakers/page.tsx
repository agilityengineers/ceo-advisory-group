import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { frontPageMetadata } from "@/features/front-page/metadata";
import { loadFrontPageView, PUBLIC_LINKS } from "@/features/front-page/view";
import { SpeakersList } from "@/features/speakers/SpeakersList";
import { loadSpeakerList } from "@/features/speakers/store";
import { getSiteFeatures } from "@/server/features";
import { findSiteByHost } from "@/server/tenancy/sites";

type Props = { params: Promise<{ host: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { host } = await params;
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site) return { title: "Not found" };
  return { ...(await frontPageMetadata(site, "Speakers")), alternates: { canonical: "/speakers" } };
}

/** The site's Speakers page: who is coming, and who has been in the room. Design file: Speakers.dc.html. */
export default async function SiteSpeakersPage({ params }: Props) {
  const { host } = await params;
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site) notFound();
  if (!(await getSiteFeatures(site.id)).isOn("speakers")) notFound();
  const [{ view }, list] = await Promise.all([loadFrontPageView(site, "published", PUBLIC_LINKS, { articles: false }), loadSpeakerList(site)]);
  return <SpeakersList view={view} coming={list.coming} past={list.past} showPast={list.showPast} />;
}
