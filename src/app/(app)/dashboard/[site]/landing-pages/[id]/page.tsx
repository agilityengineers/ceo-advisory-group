import { notFound } from "next/navigation";
import { publicOrigin } from "@/features/front-page/metadata";
import { ReviewScreen } from "@/features/landing-pages/ReviewScreen";
import { loadGroupTypes, loadLandingPage, meetingChoices, videoChoices } from "@/features/landing-pages/store";
import { requireSiteAccess } from "@/server/auth/guards";
import { primaryAddress } from "@/server/tenancy/sites";

export const metadata = { title: "Review landing page" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Dashboard, reviewing one landing page before it is published. */
export default async function ReviewLandingPage(props: { params: Promise<{ site: string; id: string }> }) {
  const { site: slug, id } = await props.params;
  const context = await requireSiteAccess(slug, "landing_pages.edit");
  if (!UUID.test(id)) notFound();
  const { site, features } = context;
  const page = await loadLandingPage(site.id, id);
  if (!page) notFound();
  const meetingsOn = features.isOn("meetings");
  const [groupTypes, meetings, address, origin, videos] = await Promise.all([
    loadGroupTypes(site.id),
    meetingsOn ? meetingChoices(site) : [],
    primaryAddress(site),
    publicOrigin(site),
    videoChoices(site.id),
  ]);
  return (
    <ReviewScreen
      key={page.id}
      slug={site.slug}
      address={address}
      siteOrigin={origin}
      id={page.id}
      status={page.status}
      liveSlug={page.liveSlug}
      hasChanges={page.hasChanges}
      visits={page.visits}
      interviewClicks={page.interviewClicks}
      doc={page.draft}
      groupType={groupTypes.find((type) => type.id === page.draft.programId)?.short ?? ""}
      meetingChoices={meetings}
      meetingsOn={meetingsOn}
      videos={videos}
      frontPageHref={context.can("front_page.edit") ? `/dashboard/${site.slug}/front-page#videos` : null}
    />
  );
}
