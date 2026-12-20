import Link from "next/link";
import { notFound } from "next/navigation";
import { advisorSignInHref, hostsOf } from "@/features/advisors/public";
import { loadArea, loadPreviewPage } from "@/features/advisors/store";
import { TrustedAdvisorsPage } from "@/features/advisors/TrustedAdvisorsPage";
import { publicOrigin } from "@/features/front-page/metadata";
import { loadFrontPageView, previewLinks } from "@/features/front-page/view";
import "@/features/front-page/preview.css";
import { requireSiteAccess } from "@/server/auth/guards";

export const metadata = { title: "Preview of your Trusted Advisors page" };

/**
 * The draft of the Trusted Advisors page, for the people who may edit it,
 * with every advisor shown as a member would see them. It lives on the
 * app's own address behind sign-in: visitors only ever get the published copy.
 */
export default async function TrustedAdvisorsPreview(props: { params: Promise<{ site: string }>; searchParams: Promise<{ profession?: string | string[] }> }) {
  const { site: slug } = await props.params;
  const { site } = await requireSiteAccess(slug, "advisors.manage");
  const profession = (await props.searchParams).profession;
  const page = await loadPreviewPage(site, { profession: typeof profession === "string" ? profession.slice(0, 80) : null });
  if (!page) notFound();
  const [{ view }, area] = await Promise.all([loadFrontPageView(site, "published", previewLinks(site.slug, await publicOrigin(site)), { articles: false }), loadArea(site.id)]);
  return (
    <>
      <div className="preview-bar" role="region" aria-label="Preview">
        <span>
          <strong>Preview of your draft.</strong> Visitors see this only after you publish.
        </span>
        <Link href={`/dashboard/${site.slug}/trusted-advisors`}>Back to Trusted Advisors</Link>
      </div>
      <TrustedAdvisorsPage view={view} page={page} hosts={hostsOf(view, page.group)} signInHref={advisorSignInHref(site.slug)} area={area} preview />
    </>
  );
}
