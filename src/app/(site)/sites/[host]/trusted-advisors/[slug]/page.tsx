import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { AdvisorProfilePage } from "@/features/advisors/AdvisorProfilePage";
import { advisorSignInHref, hostsOf } from "@/features/advisors/public";
import { advisorPath } from "@/features/advisors/rules";
import { loadPublicAdvisor } from "@/features/advisors/store";
import { frontPageMetadata } from "@/features/front-page/metadata";
import { loadFrontPageView, PUBLIC_LINKS } from "@/features/front-page/view";
import { getSiteFeatures } from "@/server/features";
import { findSiteByHost } from "@/server/tenancy/sites";

type Props = { params: Promise<{ host: string; slug: string }>; searchParams: Promise<{ key?: string | string[] }> };

const keyOf = (raw: string | string[] | undefined) => (typeof raw === "string" ? raw.slice(0, 100) : null);

/**
 * One advisor's profile at /trusted-advisors/<page name>, or nothing:
 * with the page switched off or not published, for an advisor the chair
 * removed, and, without the private link, for a members-only advisor or page.
 */
const find = cache(async (host: string, slug: string, key: string | null) => {
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site || !(await getSiteFeatures(site.id)).isOn("trusted_advisors")) return null;
  const found = await loadPublicAdvisor(site, decodeURIComponent(slug), { key });
  return found ? { site, ...found } : null;
});

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { host, slug } = await params;
  const found = await find(host, slug, keyOf((await searchParams).key));
  if (!found) return { title: "Not found" };
  const base = await frontPageMetadata(found.site, found.advisor.name);
  const description = found.advisor.line || base.description || undefined;
  const path = advisorPath(found.advisor.slug);
  return {
    ...base,
    description,
    alternates: { canonical: path },
    openGraph: { ...base.openGraph, description, url: path },
    robots: found.member ? { index: false } : undefined,
  };
}

export default async function SiteAdvisorPage({ params, searchParams }: Props) {
  const { host, slug } = await params;
  const found = await find(host, slug, keyOf((await searchParams).key));
  if (!found) notFound();
  const { view } = await loadFrontPageView(found.site, "published", PUBLIC_LINKS, { articles: false });
  return (
    <AdvisorProfilePage view={view} page={found.page} advisor={found.advisor} group={found.group} hosts={hostsOf(view, found.group)} memberKey={found.key} signInHref={advisorSignInHref(found.site.slug)} />
  );
}
