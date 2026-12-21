import Link from "next/link";
import { notFound } from "next/navigation";
import { AdvisorProfilePage } from "@/features/advisors/AdvisorProfilePage";
import { advisorSignInHref, hostsOf } from "@/features/advisors/public";
import { loadPreviewAdvisor } from "@/features/advisors/store";
import { publicOrigin } from "@/features/front-page/metadata";
import { loadFrontPageView, previewLinks } from "@/features/front-page/view";
import "@/features/front-page/preview.css";
import { requireSiteAccess } from "@/server/auth/guards";

export const metadata = { title: "Preview of an advisor's page" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One advisor's page as visitors would see it, with any changes waiting for the chair's approval. */
export default async function AdvisorPreview(props: { params: Promise<{ site: string; id: string }> }) {
  const { site: slug, id } = await props.params;
  const { site } = await requireSiteAccess(slug, "advisors.manage");
  if (!UUID.test(id)) notFound();
  const found = await loadPreviewAdvisor(site, id);
  if (!found) notFound();
  const { view } = await loadFrontPageView(site, "published", previewLinks(site.slug, await publicOrigin(site)), { articles: false });
  return (
    <>
      <div className="preview-bar" role="region" aria-label="Preview">
        <span>
          <strong>{found.hasPending ? "Preview with the changes waiting for you." : "Preview."}</strong>{" "}
          {found.hasPending ? "Visitors see them only once you approve them." : "This is the page as visitors see it."}
        </span>
        <Link href={`/dashboard/${site.slug}/trusted-advisors/${id}`}>Back to the advisor</Link>
      </div>
      <AdvisorProfilePage view={view} page={found.page} advisor={found.advisor} group={found.group} hosts={hostsOf(view, found.group)} memberKey={null} signInHref={advisorSignInHref(site.slug)} preview />
    </>
  );
}
