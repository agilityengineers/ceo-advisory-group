import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { after } from "next/server";
import { cache } from "react";
import { refreshFeeds } from "@/features/front-page/articles";
import { frontPageMetadata, publicOrigin, siteOrigin } from "@/features/front-page/metadata";
import { PUBLIC_LINKS } from "@/features/front-page/view";
import { LandingPage } from "@/features/landing-pages/LandingPage";
import { landingPath, looksLikeBot } from "@/features/landing-pages/rules";
import { countVisit, isDeletedLandingSlug, loadPublicLanding } from "@/features/landing-pages/store";
import { landingStructuredData, structuredDataText } from "@/features/landing-pages/structured-data";
import { loadLandingView } from "@/features/landing-pages/view";
import { getSiteFeatures } from "@/server/features";
import { findSiteByHost, primaryAddress } from "@/server/tenancy/sites";
import { logWarning } from "@/server/log";

type Props = { params: Promise<{ host: string; slug: string }> };

/**
 * The page at /for/<page name>, a redirect when that page was deleted, or
 * nothing: with AI landing pages switched off, or a page that has not been
 * published, the address is "not found". Read once for the title and the page.
 */
const find = cache(async (host: string, slug: string) => {
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site) return null;
  const features = await getSiteFeatures(site.id);
  if (!features.isOn("ai_landing_pages")) return null;
  const decodedSlug = decodeURIComponent(slug);
  const page = await loadPublicLanding(site.id, decodedSlug);
  if (!page) {
    if (await isDeletedLandingSlug(site.id, decodedSlug)) {
      return { kind: "deleted" as const, site };
    }
    return null;
  }
  const view = await loadLandingView(site, features, page, PUBLIC_LINKS);
  return view ? { kind: "page" as const, site, view } : null;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { host, slug } = await params;
  const found = await find(host, slug);
  if (!found || found.kind !== "page") return { title: "Not found" };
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

/** This answer's nonce, from the policy the proxy gave the request: every script tag on a page carries it. */
function nonceOf(policy: string | null): string | undefined {
  return policy?.match(/'nonce-([^']+)'/)?.[1];
}

/**
 * An industry landing page, on the site's address. Each read by a person
 * counts as one visit. With it goes a description of the page for search
 * engines (structured-data.ts): data, not a script that runs.
 */
export default async function SiteLandingPage({ params }: Props) {
  const { host, slug } = await params;
  const found = await find(host, slug);
  if (!found) notFound();
  if (found.kind === "deleted") redirect(`${await publicOrigin(found.site)}/`);
  const { site, view } = found;
  const request = await headers();
  // No cookies and no outside analytics: a plain count, leaving out programs that read pages.
  if (!looksLikeBot(request.get("user-agent"))) {
    await countVisit(site.id, view.id).catch(() => logWarning("A landing page visit could not be counted"));
  }
  if (view.staleFeeds.length > 0) {
    // Ask the feeds again once this visitor has their page.
    after(() => refreshFeeds(site.id, view.staleFeeds));
  }
  const data = landingStructuredData(view, siteOrigin(await primaryAddress(site)));
  return (
    <>
      <script type="application/ld+json" nonce={nonceOf(request.get("content-security-policy"))} dangerouslySetInnerHTML={{ __html: structuredDataText(data) }} />
      <LandingPage view={view} />
    </>
  );
}
