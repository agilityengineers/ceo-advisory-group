import { ChairPageScreen } from "@/features/chair-page/ChairPageScreen";
import { loadChairPageSetup, loadPrograms } from "@/features/chair-page/store";
import { loadTargets } from "@/features/chair-page/targets";
import { publicOrigin } from "@/features/front-page/metadata";
import { loadFrontPage } from "@/features/front-page/store";
import { loadChairs } from "@/features/settings/queries";
import { requireSiteAccess } from "@/server/auth/guards";
import { primaryAddress } from "@/server/tenancy/sites";

export const metadata = { title: "Chair page" };

/** Dashboard, Chair page. Design file: ChairPageSetup.dc.html. */
export default async function ChairPageSetupPage(props: {
  params: Promise<{ site: string }>;
  searchParams: Promise<{ chair?: string }>;
}) {
  const { site: slug } = await props.params;
  const context = await requireSiteAccess(slug, "chair_page.edit");
  const { site } = context;

  const chairs = await loadChairs(site.id);
  const requested = (await props.searchParams).chair;
  // With co-chairs, each chair starts on their own page.
  const own = chairs.find((chair) => chair.memberId === context.memberId);
  const editing = chairs.find((chair) => chair.memberId === requested) ?? own ?? chairs[0] ?? null;

  const [page, programs, address, origin, targets, front] = await Promise.all([
    editing ? loadChairPageSetup(site.id, editing.memberId) : null,
    loadPrograms(site.id),
    primaryAddress(site),
    publicOrigin(site),
    loadTargets(site, context.features),
    loadFrontPage(site.id),
  ]);

  return (
    <ChairPageScreen
      slug={site.slug}
      address={address}
      siteOrigin={origin}
      chairs={chairs}
      showChairSelect={chairs.length > 1 || (chairs.length > 0 && !own)}
      page={page}
      programs={programs}
      hasNextMeeting={editing ? targets.nextMeetingForChair(editing.memberId) !== null : false}
      coChairsOn={context.features.isOn("co_chairs")}
      frontTemplate={front.published.template}
    />
  );
}
