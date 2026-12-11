import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ChairPage } from "@/features/chair-page/ChairPage";
import { chairPagePath } from "@/features/chair-page/links";
import { loadPublicChairPage } from "@/features/chair-page/store";
import { groupLink, loadTargets, mainButton } from "@/features/chair-page/targets";
import { frontPageMetadata } from "@/features/front-page/metadata";
import { loadFrontPageView, PUBLIC_LINKS } from "@/features/front-page/view";
import { interviewPath } from "@/features/interview/rules";
import { getSiteFeatures } from "@/server/features";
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
  if (!features.isOn("chair_page")) return null;
  const page = await loadPublicChairPage(site.id, decodeURIComponent(slug));
  return page ? { site, features, page } : null;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { host, slug } = await params;
  const found = await find(host, slug);
  if (!found) return { title: "Not found" };
  const { site, page } = found;
  const base = await frontPageMetadata(site, `${page.name}, Vistage Chair`);
  // The chair's own words, not the front page's: with co-chairs that is somebody else's bio.
  const about = (page.tagline || page.story).replace(/\s+/g, " ").trim();
  const description = about.length > 160 ? `${about.slice(0, 159).replace(/\s+\S*$/, "")}…` : about || base.description || undefined;
  return {
    ...base,
    description,
    alternates: { canonical: chairPagePath(page.slug) },
    openGraph: { ...base.openGraph, description, url: chairPagePath(page.slug) },
    twitter: { ...base.twitter, description },
  };
}

/** A chair's own page, on the site's address. */
export default async function SiteChairPage({ params }: Props) {
  const { host, slug } = await params;
  const found = await find(host, slug);
  if (!found) notFound();
  const { site, features, page } = found;
  const [{ view }, targets] = await Promise.all([
    // The interview form is told the visitor came from a chair page.
    loadFrontPageView(site, "published", { ...PUBLIC_LINKS, interview: interviewPath(PUBLIC_LINKS.interview, "chair") }, { articles: false }),
    loadTargets(site, features),
  ]);
  return (
    <ChairPage
      view={view}
      page={page}
      groups={page.groups.map((group) => ({ ...group, link: groupLink({ ...group, memberId: page.memberId }, targets) }))}
      main={mainButton(page.mainButton, page.memberId, targets, { interview: view.links.interview })}
    />
  );
}
