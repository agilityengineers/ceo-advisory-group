import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { frontPageMetadata } from "@/features/front-page/metadata";
import { LEGAL_PAGES, LegalPage } from "@/features/front-page/templates/pages";
import { loadFrontPageView, PUBLIC_LINKS } from "@/features/front-page/view";
import { findSiteByHost } from "@/server/tenancy/sites";

type Props = { params: Promise<{ host: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { host } = await params;
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site) return { title: "Not found" };
  return { ...(await frontPageMetadata(site, LEGAL_PAGES.privacy)), alternates: { canonical: "/privacy" } };
}

/** A chair site's Privacy Policy page, with the published text. */
export default async function SitePrivacyPage({ params }: Props) {
  const { host } = await params;
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site) notFound();
  const { view, settings } = await loadFrontPageView(site, "published", PUBLIC_LINKS, { articles: false });
  return <LegalPage view={view} settings={settings} page="privacy" />;
}
