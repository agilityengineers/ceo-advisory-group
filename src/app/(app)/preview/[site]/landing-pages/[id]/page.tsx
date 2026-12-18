import Link from "next/link";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { refreshFeeds } from "@/features/front-page/articles";
import { publicOrigin } from "@/features/front-page/metadata";
import { previewLinks } from "@/features/front-page/view";
import "@/features/front-page/preview.css";
import { LandingPage } from "@/features/landing-pages/LandingPage";
import { loadLandingPreview } from "@/features/landing-pages/store";
import { loadLandingView } from "@/features/landing-pages/view";
import { requireSiteAccess } from "@/server/auth/guards";

export const metadata = { title: "Preview of your landing page" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The draft of a landing page, for the people who may edit it. It lives
 * on the app's own address behind sign-in: a visitor on the site's
 * address only ever gets the published copy. Nothing here is counted.
 */
export default async function LandingPreviewPage(props: { params: Promise<{ site: string; id: string }> }) {
  const { site: slug, id } = await props.params;
  const context = await requireSiteAccess(slug, "landing_pages.edit");
  if (!UUID.test(id)) notFound();
  const { site, features } = context;
  const page = await loadLandingPreview(site.id, id);
  if (!page) notFound();
  const view = await loadLandingView(site, features, page, previewLinks(site.slug, await publicOrigin(site)));
  if (!view) notFound();
  if (view.staleFeeds.length > 0) {
    // Ask the feeds again once the preview has been sent.
    after(() => refreshFeeds(site.id, view.staleFeeds));
  }

  return (
    <>
      <div className="preview-bar" role="region" aria-label="Preview">
        <span>
          <strong>Preview of your draft.</strong> Visitors see this only after you publish.
        </span>
        <Link href={`/dashboard/${site.slug}/landing-pages/${page.id}`}>Back to the review screen</Link>
      </div>
      <LandingPage view={view} />
    </>
  );
}
