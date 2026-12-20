import Link from "next/link";
import { AdvisorProfilePage } from "@/features/advisors/AdvisorProfilePage";
import { advisorSignInHref, hostsOf } from "@/features/advisors/public";
import { loadSelfPreview } from "@/features/advisors/self";
import { publicOrigin } from "@/features/front-page/metadata";
import { loadFrontPageView, PUBLIC_LINKS } from "@/features/front-page/view";
import "@/features/front-page/preview.css";
import { requireAdvisorAccess } from "@/server/auth/advisor-access";

export const metadata = { title: "Preview of your page" };

/** "Preview my page": the advisor's own page as visitors would see it, with what waits for the chair. */
export default async function AdvisorSelfPreview(props: { params: Promise<{ site: string }> }) {
  const { site: slug } = await props.params;
  const access = await requireAdvisorAccess(slug);
  const found = await loadSelfPreview(access);
  const origin = await publicOrigin(access.site);
  // On the app's own address, the site's links lead to the site itself.
  const links = { ...(Object.fromEntries(Object.entries(PUBLIC_LINKS).map(([name, path]) => [name, `${origin}${path}`])) as typeof PUBLIC_LINKS), siteOrigin: origin };
  const { view } = await loadFrontPageView(access.site, "published", links, { articles: false });
  return (
    <>
      <div className="preview-bar" role="region" aria-label="Preview">
        <span>
          <strong>Preview of your page.</strong> {found.hasPending ? "It includes the changes waiting for your chair's approval." : "This is how visitors see it."}
        </span>
        <Link href={`/advisor/${access.site.slug}`}>Back to my profile</Link>
      </div>
      <AdvisorProfilePage view={view} page={found.page} advisor={found.advisor} group={found.group} hosts={hostsOf(view, found.group)} memberKey={null} signInHref={advisorSignInHref(access.site.slug)} preview />
    </>
  );
}
