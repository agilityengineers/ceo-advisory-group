import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { after } from "next/server";
import { chairPageMetadata, PublicChairPageScreen } from "@/features/chair-page/public";
import { chairPagePath } from "@/features/chair-page/links";
import { firstChairPageSlug, loadPublicChairPageOf } from "@/features/chair-page/store";
import { refreshFeeds } from "@/features/front-page/articles";
import { frontPageMetadata, publicOrigin } from "@/features/front-page/metadata";
import { FrontPage } from "@/features/front-page/templates/FrontPage";
import { loadFrontPageView, PUBLIC_LINKS } from "@/features/front-page/view";
import { getSiteFeatures } from "@/server/features";
import { ownPageAt } from "@/server/tenancy/own-pages";
import { findSiteByHost } from "@/server/tenancy/sites";

type Props = { params: Promise<{ host: string }> };

/** The chair's page, on a domain that shows it in place of the whole site. Read once for the title and the page. */
const ownPage = cache(async (host: string) => {
  const own = await ownPageAt(host);
  const page = own ? await loadPublicChairPageOf(own.siteId, own.memberId) : null;
  return own && page ? { address: own.address, page } : null;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { host } = await params;
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site) return { title: "Not found" };
  const own = await ownPage(decodeURIComponent(host));
  if (own) return chairPageMetadata(site, own.page, own.address);
  // A free account's address only leads on to its page.
  return (await getSiteFeatures(site.id)).isOn("front_page") ? frontPageMetadata(site) : { title: site.name, robots: { index: false } };
}

/**
 * A chair site's front page: the published template with the published
 * settings. Visitors never see a draft. On a domain the chair gave to one
 * chair's own page, that page.
 */
export default async function SiteFrontPage({ params }: Props) {
  const { host } = await params;
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site) notFound();
  const own = await ownPage(decodeURIComponent(host));
  if (own) return <PublicChairPageScreen site={site} features={await getSiteFeatures(site.id)} page={own.page} home={`${await publicOrigin(site)}/`} />;
  const features = await getSiteFeatures(site.id);
  if (!features.isOn("front_page")) {
    // A free account has no front page: its address leads to its chair's one page.
    const slug = features.isOn("chair_page") ? await firstChairPageSlug(site.id) : null;
    if (!slug) notFound();
    redirect(chairPagePath(slug));
  }
  const { view, staleFeeds } = await loadFrontPageView(site, "published", PUBLIC_LINKS);
  if (staleFeeds.length > 0) {
    // Ask the feeds again once this visitor has their page.
    after(() => refreshFeeds(site.id, staleFeeds));
  }
  return <FrontPage view={view} />;
}
