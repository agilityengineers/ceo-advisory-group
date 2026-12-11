import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { loadFrontPageView, PUBLIC_LINKS } from "@/features/front-page/view";
import { SPEAKER_COOKIE } from "@/features/speakers/access";
import { speakerHosts } from "@/features/speakers/hosts";
import { speakerEditPath } from "@/features/speakers/rules";
import { selfView, speakerVisit } from "@/features/speakers/self";
import { SpeakerPage } from "@/features/speakers/SpeakerPage";
import { previewWithSubmission } from "@/features/speakers/store";
import { getSiteFeatures } from "@/server/features";
import "@/features/speakers/speaker-access.css";

type Props = { params: Promise<{ host: string; slug: string }> };

export const metadata: Metadata = { title: "Preview of your speaker page", robots: { index: false, follow: false } };

/** The speaker's preview: the page as it would look with what they added. Only their cookie opens it. */
export default async function SpeakerSelfPreview({ params }: Props) {
  const { host: rawHost, slug: rawSlug } = await params;
  const host = decodeURIComponent(rawHost);
  const slug = decodeURIComponent(rawSlug);
  const visit = await speakerVisit(host, slug, (await cookies()).get(SPEAKER_COOKIE)?.value);
  if (!visit) redirect(speakerEditPath(slug));
  const { site, record } = visit;
  const page = await previewWithSubmission(site, record.row.id);
  if (!page) notFound();
  const [{ view }, features, self] = await Promise.all([
    loadFrontPageView(site, "published", PUBLIC_LINKS, { articles: false }),
    getSiteFeatures(site.id),
    selfView(site, record),
  ]);
  const hosts = await speakerHosts(site.id, view, page.doc.next.sendTo);
  return (
    <>
      <div className="sa-preview" role="region" aria-label="Preview">
        <span>
          <strong>Preview of your page, with what you added.</strong> Nothing shows to visitors until {self.chairFirst} approves it.
        </span>
        <a href={speakerEditPath(slug)}>Back to your speaker page</a>
      </div>
      <SpeakerPage view={view} page={page} hosts={hosts} preworkOn={features.isOn("speaker_prework")} preview />
    </>
  );
}
