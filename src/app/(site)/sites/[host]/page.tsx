import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { refreshFeeds } from "@/features/front-page/articles";
import { frontPageMetadata } from "@/features/front-page/metadata";
import { FrontPage } from "@/features/front-page/templates/FrontPage";
import { loadFrontPageView, PUBLIC_LINKS } from "@/features/front-page/view";
import { findSiteByHost } from "@/server/tenancy/sites";

type Props = { params: Promise<{ host: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { host } = await params;
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site) return { title: "Not found" };
  return frontPageMetadata(site);
}

/**
 * A chair site's front page: the published template with the published
 * settings. Visitors never see a draft.
 */
export default async function SiteFrontPage({ params }: Props) {
  const { host } = await params;
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site) notFound();
  const { view, staleFeeds } = await loadFrontPageView(site, "published", PUBLIC_LINKS);
  if (staleFeeds.length > 0) {
    // Ask the feeds again once this visitor has their page.
    after(() => refreshFeeds(site.id, staleFeeds));
  }
  return <FrontPage view={view} />;
}
