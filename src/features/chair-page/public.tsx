import "server-only";
import type { Metadata } from "next";
import { frontPageMetadata, siteOrigin } from "@/features/front-page/metadata";
import { loadFrontPageView, PUBLIC_LINKS, type PageLinks } from "@/features/front-page/view";
import { interviewPath } from "@/features/interview/rules";
import type { SiteFeatures } from "@/server/features";
import type { SiteRecord } from "@/server/tenancy/sites";
import { ChairPage } from "./ChairPage";
import { chairPagePath } from "./links";
import type { PublicChairPage } from "./store";
import { groupLink, loadTargets, mainButton } from "./targets";

/**
 * A chair's own page as visitors get it: at /chair/<name> on the site, or
 * at the front door of a domain that shows nothing else (`ownAddress`).
 */

export async function chairPageMetadata(
  site: SiteRecord,
  page: PublicChairPage,
  /** A domain the page has to itself, or, for a free account, its place on the main domain. */
  at?: string | { origin: string; path: string },
): Promise<Metadata> {
  const ownAddress = typeof at === "string" ? at : undefined;
  const elsewhere = typeof at === "object" ? at : null;
  const base = await frontPageMetadata(site, `${page.name}, Vistage Chair`);
  // The chair's own words, not the front page's: with co-chairs that is somebody else's bio.
  const about = (page.tagline || page.story).replace(/\s+/g, " ").trim();
  const description = about.length > 160 ? `${about.slice(0, 159).replace(/\s+\S*$/, "")}…` : about || base.description || undefined;
  const path = elsewhere ? elsewhere.path : ownAddress ? "/" : chairPagePath(page.slug);
  return {
    ...base,
    ...(elsewhere ? { metadataBase: new URL(elsewhere.origin) } : ownAddress ? { metadataBase: new URL(siteOrigin(ownAddress)) } : {}),
    description,
    alternates: { canonical: path },
    openGraph: { ...base.openGraph, description, url: path },
    twitter: { ...base.twitter, description },
  };
}

/**
 * `home` is where the site's name at the top leads: the whole site.
 * `links` are for a page shown somewhere other than its own site: a free
 * account's page, on the main domain.
 */
export async function PublicChairPageScreen({
  site,
  features,
  page,
  home = PUBLIC_LINKS.home,
  links = PUBLIC_LINKS,
}: {
  site: SiteRecord;
  features: SiteFeatures;
  page: PublicChairPage;
  home?: string;
  links?: PageLinks;
}) {
  const [{ view }, targets] = await Promise.all([
    // The interview form is told the visitor came from a chair page.
    loadFrontPageView(site, "published", { ...links, home: links === PUBLIC_LINKS ? home : links.home, interview: interviewPath(links.interview, "chair") }, { articles: false }),
    loadTargets(site, features),
  ]);
  return (
    <ChairPage
      view={view}
      page={page}
      groups={page.groups.map((group) => ({ ...group, link: groupLink(group, targets) }))}
      main={mainButton(page.mainButton, page.memberId, targets, { interview: view.links.interview })}
    />
  );
}
