import { loadChairChoices } from "@/features/admin/main-site/store";
import { BoardScreen } from "@/features/leads/BoardScreen";
import { loadBoard, loadPerson } from "@/features/leads/store";
import type { SlackBoardView } from "@/features/slack/SlackBoardCard";
import { loadSlack } from "@/features/slack/store";
import { requireSiteAccess } from "@/server/auth/guards";
import { findMainSite, isMainSite } from "@/server/tenancy/sites";
import { dashboardAddress } from "@/server/free-pages";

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
  const [board, address, person, chairs, slackView] = await Promise.all([
    loadBoard(site.id),
    dashboardAddress(site),
    wanted && UUID.test(wanted) ? loadPerson(site.id, wanted) : null,
    sendsToChairs ? loadChairChoices(context.viewer) : null,
    // Null while Slack is switched off for the site: then the board shows nothing of it.
    main ? null : loadSlack(site.id, context.features),
  ]);
  const slack: SlackBoardView | null = slackView
    ? {
        connected: slackView.connected,
        channel: slackView.channel,
        kinds: slackView.postKinds,
        settingsHref: context.can("site.settings") ? `/dashboard/${site.slug}/profile` : null,
      }
    : null;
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
      home={site.isHome ? { mainName: (await findMainSite())?.name ?? "the general site" } : null}
      slack={slack}
    />
  );
}
