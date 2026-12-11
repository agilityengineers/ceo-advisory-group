import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { EventPage } from "@/features/events/EventPage";
import { loadEventPageParts } from "@/features/events/page";
import { eventPath } from "@/features/events/rules";
import { loadPublicEvent } from "@/features/events/store";
import { frontPageMetadata } from "@/features/front-page/metadata";
import { PUBLIC_LINKS } from "@/features/front-page/view";
import { getSiteFeatures } from "@/server/features";
import { findSiteByHost } from "@/server/tenancy/sites";

type Props = { params: Promise<{ host: string; slug: string }> };

/**
 * The event at /events/<page name>, or nothing: with Events switched off,
 * or an event that has not been published, the address is "not found".
 * Read once for the title and the page.
 */
const find = cache(async (host: string, slug: string) => {
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site) return null;
  const features = await getSiteFeatures(site.id);
  if (!features.isOn("events")) return null;
  const event = await loadPublicEvent(site, decodeURIComponent(slug));
  return event ? { site, features, event } : null;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { host, slug } = await params;
  const found = await find(host, slug);
  if (!found) return { title: "Not found" };
  const { site, event } = found;
  const base = await frontPageMetadata(site, event.doc.name);
  const about = event.doc.description.replace(/\s+/g, " ").trim();
  const description = about.length > 160 ? `${about.slice(0, 159).replace(/\s+\S*$/, "")}…` : about || base.description || undefined;
  const path = eventPath(event.slug);
  return {
    ...base,
    description,
    alternates: { canonical: path },
    openGraph: { ...base.openGraph, description, url: path },
    twitter: { ...base.twitter, description },
  };
}

/** An event page, on the site's address. */
export default async function SiteEventPage({ params }: Props) {
  const { host, slug } = await params;
  const found = await find(host, slug);
  if (!found) notFound();
  const { site, features, event } = found;
  const { view, hosts, context } = await loadEventPageParts(site, features, event, PUBLIC_LINKS);
  return <EventPage view={view} event={event} hosts={hosts} context={context} timeZone={site.timeZone} />;
}
