import { EventsList } from "@/features/events/EventsList";
import { listEvents } from "@/features/events/store";
import { publicOrigin } from "@/features/front-page/metadata";
import { loadRecipientOffers } from "@/features/recipients/store";
import { requireSiteAccess } from "@/server/auth/guards";
import { loadCoHosting } from "@/server/event-hosts";
import { primaryAddress } from "@/server/tenancy/sites";

export const metadata = { title: "Events" };

/** Dashboard, Events: the site's events, and the events this person co-hosts for other groups. */
export default async function EventsPage(props: { params: Promise<{ site: string }> }) {
  const { site: slug } = await props.params;
  const { site, viewer } = await requireSiteAccess(slug, "events.edit");
  const [events, address, origin, coHosting, offers] = await Promise.all([
    listEvents(site),
    primaryAddress(site),
    publicOrigin(site),
    loadCoHosting(viewer),
    loadRecipientOffers(site, "event"),
  ]);
  return <EventsList slug={site.slug} address={address} siteOrigin={origin} events={events} offers={offers} coHosting={coHosting.events} />;
}
