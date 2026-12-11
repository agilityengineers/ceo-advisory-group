import { BoardScreen } from "@/features/leads/BoardScreen";
import { loadBoard, loadPerson } from "@/features/leads/store";
import { requireSiteAccess } from "@/server/auth/guards";
import { primaryAddress } from "@/server/tenancy/sites";

export const metadata = { title: "Guests & leads" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Dashboard, Guests & leads. Design file: GuestsLeads.dc.html. */
export default async function LeadsPage(props: { params: Promise<{ site: string }>; searchParams: Promise<{ person?: string }> }) {
  const { site: slug } = await props.params;
  const context = await requireSiteAccess(slug, "leads.work");
  const { site } = context;
  const wanted = (await props.searchParams).person;
  // Who has left the board is worked out now, as the page is read.
  const [board, address, person] = await Promise.all([
    loadBoard(site.id),
    primaryAddress(site),
    wanted && UUID.test(wanted) ? loadPerson(site.id, wanted) : null,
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
    />
  );
}
