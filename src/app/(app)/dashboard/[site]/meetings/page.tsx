import { publicOrigin } from "@/features/front-page/metadata";
import { MeetingsList } from "@/features/meetings/MeetingsList";
import { listMeetings } from "@/features/meetings/store";
import { loadRecipientOffers } from "@/features/recipients/store";
import { timeZoneOptions } from "@/features/time/zones";
import { requireSiteAccess } from "@/server/auth/guards";
import { primaryAddress } from "@/server/tenancy/sites";

export const metadata = { title: "Group meeting pages" };

/** Dashboard, Group meeting pages: the site's meeting pages. */
export default async function MeetingsPage(props: { params: Promise<{ site: string }> }) {
  const { site: slug } = await props.params;
  const { site } = await requireSiteAccess(slug, "meetings.edit");
  const [meetings, address, origin, offers] = await Promise.all([
    listMeetings(site.id),
    primaryAddress(site),
    publicOrigin(site),
    loadRecipientOffers(site, "meeting"),
  ]);
  return (
    <MeetingsList
      slug={site.slug}
      address={address}
      siteOrigin={origin}
      meetings={meetings}
      offers={offers}
      timeZone={site.timeZone}
      timeZones={timeZoneOptions()}
    />
  );
}
