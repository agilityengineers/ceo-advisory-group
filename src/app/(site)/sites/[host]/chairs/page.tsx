import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { frontPageMetadata, originMaker } from "@/features/front-page/metadata";
import { loadFrontPageView, PUBLIC_LINKS } from "@/features/front-page/view";
import { CHAIRS_PAGE, ChairsPage } from "@/features/main-site/ChairsPage";
import { loadChairDirectory } from "@/server/main-site";
import { findSiteByHost, isMainSite } from "@/server/tenancy/sites";

type Props = { params: Promise<{ host: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { host } = await params;
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site || !isMainSite(site)) return { title: "Not found" };
  return frontPageMetadata(site, CHAIRS_PAGE.title);
}

/**
 * "Meet the chairs": only the platform's own site has this page. On a
 * chair's site the address is "not found", like any page that does not exist.
 */
export default async function SiteChairsPage({ params }: Props) {
  const { host } = await params;
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site || !isMainSite(site)) notFound();
  const [{ view }, sites] = await Promise.all([
    loadFrontPageView(site, "published", PUBLIC_LINKS, { articles: false }),
    loadChairDirectory(await originMaker()),
  ]);
  return <ChairsPage view={view} sites={sites} />;
}
