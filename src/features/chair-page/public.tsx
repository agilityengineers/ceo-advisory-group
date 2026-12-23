import "server-only";
import type { Metadata } from "next";
import { frontPageMetadata, siteOrigin } from "@/features/front-page/metadata";
import { loadFrontPageView, PUBLIC_LINKS } from "@/features/front-page/view";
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

export async function chairPageMetadata(site: SiteRecord, page: PublicChairPage, ownAddress?: string): Promise<Metadata> {
  const base = await frontPageMetadata(site, `${page.name}, Vistage Chair`);
  // The chair's own words, not the front page's: with co-chairs that is somebody else's bio.
  const about = (page.tagline || page.story).replace(/\s+/g, " ").trim();
  const description = about.length > 160 ? `${about.slice(0, 159).replace(/\s+\S*$/, "")}…` : about || base.description || undefined;
  const path = ownAddress ? "/" : chairPagePath(page.slug);
  return {
    ...base,
    ...(ownAddress ? { metadataBase: new URL(siteOrigin(ownAddress)) } : {}),
    description,
    alternates: { canonical: path },
    openGraph: { ...base.openGraph, description, url: path },
    twitter: { ...base.twitter, description },
  };
}

/** `home` is where the site's name at the top leads: the whole site. */
export async function PublicChairPageScreen({ site, features, page, home = PUBLIC_LINKS.home }: { site: SiteRecord; features: SiteFeatures; page: PublicChairPage; home?: string }) {
  const [{ view }, targets] = await Promise.all([
    // The interview form is told the visitor came from a chair page.
    loadFrontPageView(site, "published", { ...PUBLIC_LINKS, home, interview: interviewPath(PUBLIC_LINKS.interview, "chair") }, { articles: false }),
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
