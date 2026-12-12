import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { frontPageMetadata } from "@/features/front-page/metadata";
import { PUBLIC_LINKS } from "@/features/front-page/view";
import { LandingPage } from "@/features/landing-pages/LandingPage";
import { landingPath, looksLikeBot } from "@/features/landing-pages/rules";
import { countVisit, loadPublicLanding } from "@/features/landing-pages/store";
import { loadLandingView } from "@/features/landing-pages/view";
import { getSiteFeatures } from "@/server/features";
import { findSiteByHost } from "@/server/tenancy/sites";
import { logWarning } from "@/server/log";

type Props = { params: Promise<{ host: string; slug: string }> };

/**
 * The page at /for/<page name>, or nothing: with AI landing pages
 * switched off, or a page that has not been published, the address is
 * "not found". Read once for the title and the page.
 */
const find = cache(async (host: string, slug: string) => {
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site) return null;
  const features = await getSiteFeatures(site.id);
  if (!features.isOn("ai_landing_pages")) return null;
  const page = await loadPublicLanding(site.id, decodeURIComponent(slug));
  if (!page) return null;
  const view = await loadLandingView(site, features, page, PUBLIC_LINKS);
  return view ? { site, view } : null;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { host, slug } = await params;
  const found = await find(host, slug);
  if (!found) return { title: "Not found" };
  const { site, view } = found;
  const base = await frontPageMetadata(site);
  const title = view.doc.copy.seoTitle || view.doc.copy.headline;
  const description = view.doc.copy.seoDescription || undefined;
  const path = landingPath(view.slug);
  return {
    ...base,
    title: { absolute: title },
    description,
    alternates: { canonical: path },
    openGraph: { ...base.openGraph, title, description, url: path },
    twitter: { ...base.twitter, title, description },
  };
}

/** An industry landing page, on the site's address. Each read by a person counts as one visit. */
export default async function SiteLandingPage({ params }: Props) {
  const { host, slug } = await params;
  const found = await find(host, slug);
  if (!found) notFound();
  const { site, view } = found;
  // No cookies and no outside analytics: a plain count, leaving out programs that read pages.
  if (!looksLikeBot((await headers()).get("user-agent"))) {
    await countVisit(site.id, view.id).catch(() => logWarning("A landing page visit could not be counted"));
  }
  return <LandingPage view={view} />;
}
