import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { chairPageMetadata, PublicChairPageScreen } from "@/features/chair-page/public";
import { loadPublicChairPage } from "@/features/chair-page/store";
import { originMaker } from "@/features/front-page/metadata";
import { getSiteFeatures } from "@/server/features";
import { ownPageOf } from "@/server/tenancy/own-pages";
import { findSiteByHost } from "@/server/tenancy/sites";

type Props = { params: Promise<{ host: string; slug: string }> };

/**
 * The page at /chair/<page name>, or nothing: with the Chair page feature
 * off, or the chair sending people to the page Vistage provides, the
 * address is "not found". Read once for the title and the page.
 */
const find = cache(async (host: string, slug: string) => {
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site) return null;
  const features = await getSiteFeatures(site.id);
  // A free account's page is on the main domain, and nowhere else.
  if (!features.isOn("chair_page") || !features.isOn("front_page")) return null;
  const page = await loadPublicChairPage(site.id, decodeURIComponent(slug));
  return page ? { site, features, page } : null;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { host, slug } = await params;
  const found = await find(host, slug);
  return found ? chairPageMetadata(found.site, found.page) : { title: "Not found" };
}

/** A chair's own page, on the site's address. When it has a domain to itself, it is there and only there. */
export default async function SiteChairPage({ params }: Props) {
  const { host, slug } = await params;
  const found = await find(host, slug);
  if (!found) notFound();
  const own = await ownPageOf(found.site.id, found.page.memberId);
  if (own) redirect(`${(await originMaker())(own.address)}/`);
  return <PublicChairPageScreen {...found} />;
}
