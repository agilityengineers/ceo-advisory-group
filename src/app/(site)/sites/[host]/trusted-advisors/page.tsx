import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { advisorSignInHref, hostsOf } from "@/features/advisors/public";
import { STARTING_HEADLINE } from "@/features/advisors/rules";
import { loadArea, loadPublicPage } from "@/features/advisors/store";
import { TrustedAdvisorsPage } from "@/features/advisors/TrustedAdvisorsPage";
import { frontPageMetadata } from "@/features/front-page/metadata";
import { loadFrontPageView, PUBLIC_LINKS } from "@/features/front-page/view";
import { getSiteFeatures } from "@/server/features";
import { findSiteByHost } from "@/server/tenancy/sites";

type Props = { params: Promise<{ host: string }>; searchParams: Promise<{ key?: string | string[]; profession?: string | string[] }> };

const one = (raw: string | string[] | undefined, max: number) => (typeof raw === "string" ? raw.slice(0, max) : null);

/**
 * The page at /trusted-advisors, or nothing: with the page switched off,
 * or before the chair has published it, the address is "not found".
 * `?key=` is the members' private link; `?profession=` is the filter.
 */
const find = cache(async (host: string, key: string | null, profession: string | null) => {
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site || !(await getSiteFeatures(site.id)).isOn("trusted_advisors")) return null;
  const page = await loadPublicPage(site, { key, profession });
  return page ? { site, page } : null;
});

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { host } = await params;
  const query = await searchParams;
  const found = await find(host, one(query.key, 100), one(query.profession, 80));
  if (!found) return { title: "Not found" };
  const base = await frontPageMetadata(found.site, "Trusted Advisors");
  // The page's own headline, as drawn: never a chair's bio, which may be a chair who does not lead this group.
  const description = found.page.doc.headline || STARTING_HEADLINE;
  return {
    ...base,
    description,
    alternates: { canonical: "/trusted-advisors" },
    openGraph: { ...base.openGraph, description, url: "/trusted-advisors" },
    // A members-only page, and the private link, are not for search engines.
    robots: found.page.doc.membersOnly || found.page.key ? { index: false } : undefined,
  };
}

export default async function SiteTrustedAdvisorsPage({ params, searchParams }: Props) {
  const { host } = await params;
  const query = await searchParams;
  const found = await find(host, one(query.key, 100), one(query.profession, 80));
  if (!found) notFound();
  const { site, page } = found;
  const [{ view }, area] = await Promise.all([loadFrontPageView(site, "published", PUBLIC_LINKS, { articles: false }), loadArea(site.id)]);
  return <TrustedAdvisorsPage view={view} page={page} hosts={hostsOf(view, page.group)} signInHref={advisorSignInHref(site.slug)} area={area} />;
}
