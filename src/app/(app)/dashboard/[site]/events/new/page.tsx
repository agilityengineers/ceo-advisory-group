import { EventScreen } from "@/features/events/EventScreen";
import { loadNewEventScreen } from "@/features/events/setup";
import { requireSiteAccess } from "@/server/auth/guards";

export const metadata = { title: "New event" };

/** Dashboard, New event. Design file: EventSetup.dc.html. */
export default async function NewEventPage(props: { params: Promise<{ site: string }> }) {
  const { site: slug } = await props.params;
  const context = await requireSiteAccess(slug, "events.edit");
  return <EventScreen {...await loadNewEventScreen(context)} />;
}
