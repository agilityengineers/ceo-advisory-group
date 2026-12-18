import { notFound } from "next/navigation";
import { publicOrigin } from "@/features/front-page/metadata";
import { loadAiConnections } from "@/features/landing-pages/keys";
import { loadPromotedChoices } from "@/features/landing-pages/meeting";
import { ReviewScreen } from "@/features/landing-pages/ReviewScreen";
import { loadGroupTypes, loadLandingPage, meetingChoices } from "@/features/landing-pages/store";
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
  const [groupTypes, meetings, meetingInfo, connections, address, origin] = await Promise.all([
    loadGroupTypes(site.id),
    meetingsOn ? meetingChoices(site) : [],
    loadPromotedChoices(site, features, page.draft.programId),
    loadAiConnections(site.id),
    primaryAddress(site),
    publicOrigin(site),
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
      meetingInfo={meetingInfo}
      aiConnected={connections.anthropic || connections.openai}
    />
  );
}
