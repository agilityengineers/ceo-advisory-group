import { loadFeedStates } from "@/features/front-page/articles";
import { FrontPageScreen } from "@/features/front-page/FrontPageScreen";
import { loadFrontPage } from "@/features/front-page/store";
import { loadChairs } from "@/features/settings/queries";
import { requireSiteAccess } from "@/server/auth/guards";
import { primaryAddress } from "@/server/tenancy/sites";

export const metadata = { title: "Front page" };

/** Front page settings. Design file: Dashboard.dc.html. */
export default async function FrontPageSettingsPage(props: { params: Promise<{ site: string }> }) {
  const { site: slug } = await props.params;
  const context = await requireSiteAccess(slug, "front_page.edit");
  const { site } = context;

  const [frontPage, chairs, kicker] = await Promise.all([loadFrontPage(site.id), loadChairs(site.id), primaryAddress(site)]);
  const feeds = await loadFeedStates(site.id, frontPage.draft.feeds);

  return (
    <FrontPageScreen
      slug={site.slug}
      kicker={kicker}
      siteName={site.name}
      draft={frontPage.draft}
      hasChanges={frontPage.hasChanges}
      feeds={feeds}
      coChairsOn={context.features.isOn("co_chairs")}
      landingPagesOn={context.features.isOn("ai_landing_pages")}
      chairCount={chairs.length}
      profileHref={context.can("site.settings") ? `/dashboard/${site.slug}/profile` : null}
      year={new Date().getFullYear()}
    />
  );
}
