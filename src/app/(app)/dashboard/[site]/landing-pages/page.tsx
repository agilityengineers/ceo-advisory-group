import { publicOrigin } from "@/features/front-page/metadata";
import { loadAiConnections } from "@/features/landing-pages/keys";
import { LandingSetup } from "@/features/landing-pages/LandingSetup";
import { listLandingPages, loadGroupTypes, loadLandingChoices, meetingChoices, pagesWithOldMeetingWording } from "@/features/landing-pages/store";
import { requireSiteAccess } from "@/server/auth/guards";
import { primaryAddress } from "@/server/tenancy/sites";

export const metadata = { title: "Landing pages" };

/** Dashboard, Landing pages. Design file: LandingSetup.dc.html. */
export default async function LandingPagesPage(props: { params: Promise<{ site: string }> }) {
  const { site: slug } = await props.params;
  const context = await requireSiteAccess(slug, "landing_pages.edit");
  const { site, features } = context;
  const meetingsOn = features.isOn("meetings");
  const [pages, oldWording, connections, groupTypes, meetings, address, origin, choices] = await Promise.all([
    listLandingPages(site.id),
    pagesWithOldMeetingWording(site, features),
    loadAiConnections(site.id),
    loadGroupTypes(site.id),
    meetingsOn ? meetingChoices(site) : [],
    primaryAddress(site),
    publicOrigin(site),
    loadLandingChoices(site.id),
  ]);
  return (
    <LandingSetup
      slug={site.slug}
      address={address}
      siteOrigin={origin}
      connections={connections}
      mayManageKeys={context.actsAsChair}
      groupTypes={groupTypes}
      professions={choices.professions}
      industries={choices.industries}
      meetingChoices={meetings}
      meetingsOn={meetingsOn}
      pages={pages}
      oldWording={oldWording}
    />
  );
}
