import { notFound, redirect } from "next/navigation";
import { EventScreen } from "@/features/events/EventScreen";
import { loadEventScreen } from "@/features/events/setup";
import { requireEventAccess } from "@/server/auth/event-access";

export const metadata = { title: "Co-host an event" };

/**
 * An event a chair from another group co-hosts. Design file:
 * EventSetup.dc.html. Everything here is read through the event's own
 * door, which opens onto this one event and nothing else of the site.
 */
export default async function CoHostEventPage(props: { params: Promise<{ site: string; id: string }> }) {
  const { site: slug, id } = await props.params;
  const access = await requireEventAccess(slug, id);
  if (access.kind === "member") redirect(`/dashboard/${access.site.slug}/events/${access.eventId}`);
  const screen = await loadEventScreen(access);
  if (!screen) notFound();
  return <EventScreen key={screen.id} {...screen} />;
}
