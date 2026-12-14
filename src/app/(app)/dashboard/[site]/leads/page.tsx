import { loadChairChoices } from "@/features/admin/main-site/store";
import { BoardScreen } from "@/features/leads/BoardScreen";
import { loadBoard, loadPerson } from "@/features/leads/store";
import { requireSiteAccess } from "@/server/auth/guards";
import { isMainSite, primaryAddress } from "@/server/tenancy/sites";

export const metadata = { title: "Guests & leads" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Dashboard, Guests & leads. Design file: GuestsLeads.dc.html. */
export default async function LeadsPage(props: { params: Promise<{ site: string }>; searchParams: Promise<{ person?: string }> }) {
  const { site: slug } = await props.params;
  const context = await requireSiteAccess(slug, "leads.work");
  const { site } = context;
  const wanted = (await props.searchParams).person;
  // Who has left the board is worked out now, as the page is read.
  // The platform's own board is where the super admin follows up each person. Sending one on to a
  // chair from here is a switch of its own, which starts off.
  const main = isMainSite(site);
  const sendsToChairs = main && context.viewer.isSuperAdmin && context.features.isOn("send_to_chair");
  const [board, address, person, chairs] = await Promise.all([
    loadBoard(site.id),
    primaryAddress(site),
    wanted && UUID.test(wanted) ? loadPerson(site.id, wanted) : null,
    sendsToChairs ? loadChairChoices(context.viewer) : null,
  ]);
  return (
    <BoardScreen
      slug={site.slug}
      address={address}
      board={board}
      timeZone={site.timeZone}
      openPerson={person}
      canOpenTeam={context.can("site.team")}
      canEditMeetings={context.can("meetings.edit")}
      mainSite={main ? { sendTo: chairs } : null}
    />
  );
}
