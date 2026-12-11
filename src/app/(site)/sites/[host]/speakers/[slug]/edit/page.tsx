import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { loadFrontPageView, PUBLIC_LINKS } from "@/features/front-page/view";
import { SPEAKER_COOKIE } from "@/features/speakers/access";
import { AccessBar, CodeEntry, SpeakerOwnPage } from "@/features/speakers/SpeakerAccessScreen";
import { selfView, speakerEntry, speakerVisit } from "@/features/speakers/self";
import { findSiteByHost } from "@/server/tenancy/sites";

type Props = { params: Promise<{ host: string; slug: string }> };

// Only the speaker uses this page: search engines are asked to leave it alone.
export const metadata: Metadata = { title: "Your speaker page", robots: { index: false, follow: false } };

/**
 * What a speaker sees, at /speakers/<page name>/edit on the chair's site.
 * Not part of the site's navigation. The code opens it; the cookie a
 * right code earns keeps it open for a few hours, for this speaker only.
 */
export default async function SpeakerEditPage({ params }: Props) {
  const { host: rawHost, slug: rawSlug } = await params;
  const host = decodeURIComponent(rawHost);
  const slug = decodeURIComponent(rawSlug);
  const site = await findSiteByHost(host);
  if (!site) notFound();
  const cookie = (await cookies()).get(SPEAKER_COOKIE)?.value;
  const visit = await speakerVisit(host, slug, cookie);
  const { view: front } = await loadFrontPageView(site, "published", PUBLIC_LINKS, { articles: false });
  const brand = { siteName: front.siteName, logo: front.logo };
  if (visit) {
    const view = await selfView(visit.site, visit.record);
    return (
      <div className="sa">
        <AccessBar brand={brand} name={view.name} />
        <SpeakerOwnPage view={view} />
      </div>
    );
  }
  const entry = await speakerEntry(host, slug);
  if (!entry) notFound();
  return (
    <div className="sa">
      <AccessBar brand={brand} name={entry.name} />
      <CodeEntry slug={slug} chairName={entry.chairName} groupName={entry.groupName} state={entry.state} />
    </div>
  );
}
