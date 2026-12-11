import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { frontPageMetadata } from "@/features/front-page/metadata";
import { loadFrontPageView, PUBLIC_LINKS } from "@/features/front-page/view";
import { speakerHosts } from "@/features/speakers/hosts";
import { speakerPath } from "@/features/speakers/rules";
import { SpeakerPage } from "@/features/speakers/SpeakerPage";
import { loadPublicSpeaker } from "@/features/speakers/store";
import { getSiteFeatures } from "@/server/features";
import { findSiteByHost } from "@/server/tenancy/sites";

type Props = { params: Promise<{ host: string; slug: string }>; searchParams: Promise<{ key?: string | string[] }> };

/**
 * The page at /speakers/<page name>, or nothing: with Speaker pages
 * switched off, a page that has not been published, or one taken down
 * after its meeting, the address is "not found". `?key=` is the private
 * link that opens members-only resources.
 */
const find = cache(async (host: string, slug: string, key: string | null) => {
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site) return null;
  const features = await getSiteFeatures(site.id);
  if (!features.isOn("speakers")) return null;
  const page = await loadPublicSpeaker(site, decodeURIComponent(slug), { key });
  return page ? { site, features, page } : null;
});

const keyOf = (raw: string | string[] | undefined) => (typeof raw === "string" ? raw.slice(0, 100) : null);

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { host, slug } = await params;
  const key = keyOf((await searchParams).key);
  const found = await find(host, slug, key);
  if (!found) return { title: "Not found" };
  const { site, page } = found;
  const base = await frontPageMetadata(site, page.doc.name);
  const about = (page.talk?.summary || page.doc.about).replace(/\s+/g, " ").trim();
  const description = about.length > 160 ? `${about.slice(0, 159).replace(/\s+\S*$/, "")}…` : about || base.description || undefined;
  const path = speakerPath(page.slug);
  return {
    ...base,
    description,
    alternates: { canonical: path },
    openGraph: { ...base.openGraph, description, url: path },
    twitter: { ...base.twitter, description },
    // The private link is not for search engines, and neither is a talk that has been given.
    robots: key || page.timing === "after" ? { index: false } : undefined,
  };
}

export default async function SiteSpeakerPage({ params, searchParams }: Props) {
  const { host, slug } = await params;
  const found = await find(host, slug, keyOf((await searchParams).key));
  if (!found) notFound();
  const { site, features, page } = found;
  const { view } = await loadFrontPageView(site, "published", PUBLIC_LINKS, { articles: false });
  const hosts = await speakerHosts(site.id, view, page.doc.next.sendTo);
  return <SpeakerPage view={view} page={page} hosts={hosts} preworkOn={features.isOn("speaker_prework")} />;
}
