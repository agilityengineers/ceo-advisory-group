import Link from "next/link";
import { notFound } from "next/navigation";
import { publicOrigin } from "@/features/front-page/metadata";
import { loadFrontPageView, previewLinks } from "@/features/front-page/view";
import "@/features/front-page/preview.css";
import { speakerHosts } from "@/features/speakers/hosts";
import { SpeakerPage } from "@/features/speakers/SpeakerPage";
import { loadSpeakerPreview } from "@/features/speakers/store";
import { requireSiteAccess } from "@/server/auth/guards";

export const metadata = { title: "Preview of your speaker page" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The draft of a speaker page, for the people who may edit it. It lives
 * on the app's own address behind sign-in: a visitor on the site's
 * address only ever gets the published copy.
 */
export default async function SpeakerPreviewPage(props: { params: Promise<{ site: string; id: string }> }) {
  const { site: slug, id } = await props.params;
  const context = await requireSiteAccess(slug, "speakers.edit");
  if (!UUID.test(id)) notFound();
  const { site } = context;
  const page = await loadSpeakerPreview(site, id);
  if (!page) notFound();
  const { view } = await loadFrontPageView(site, "published", previewLinks(site.slug, await publicOrigin(site)), { articles: false });
  const hosts = await speakerHosts(site.id, view, page.doc.next.sendTo);
  return (
    <>
      <div className="preview-bar" role="region" aria-label="Preview">
        <span>
          <strong>Preview of your draft.</strong> Visitors see this only after you publish.
        </span>
        <Link href={`/dashboard/${site.slug}/speakers/${id}`}>Back to the speaker&apos;s settings</Link>
      </div>
      <SpeakerPage view={view} page={page} hosts={hosts} preworkOn={context.features.isOn("speaker_prework")} preview />
    </>
  );
}
