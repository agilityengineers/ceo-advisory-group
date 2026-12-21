import { notFound } from "next/navigation";
import { publicOrigin } from "@/features/front-page/metadata";
import { loadFrontPageView, PUBLIC_LINKS } from "@/features/front-page/view";
import { groupChairsOf } from "@/features/groups/public";
import { loadPublicGroupFor } from "@/features/groups/store";
import { loadAiConnections } from "@/features/landing-pages/keys";
import { loadPromotedChoices } from "@/features/landing-pages/meeting";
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
  const [groupTypes, meetings, meetingInfo, connections, address, origin, front, videos, group] = await Promise.all([
    loadGroupTypes(site.id),
    meetingsOn ? meetingChoices(site) : [],
    loadPromotedChoices(site, features, page.draft.programId),
    loadAiConnections(site.id),
    primaryAddress(site),
    publicOrigin(site),
    // The chairs as the site shows them (one, or two co-chairs), and the feeds its front page reads.
    loadFrontPageView(site, "published", PUBLIC_LINKS, { articles: false }),
    videoChoices(site.id),
    // The page's group: the chairs it can show are the ones who lead it.
    loadPublicGroupFor(site.id, { programId: page.draft.programId }),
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
      chairs={groupChairsOf(front.view.everyChair, group).map((chair) => ({ memberId: chair.memberId, name: chair.name, title: chair.title, photoUrl: chair.photoUrl }))}
      frontFeeds={front.settings.feeds.length}
      frontTemplate={front.view.template}
      videos={videos}
      frontPageHref={context.can("front_page.edit") ? `/dashboard/${site.slug}/front-page#videos` : null}
    />
  );
}
