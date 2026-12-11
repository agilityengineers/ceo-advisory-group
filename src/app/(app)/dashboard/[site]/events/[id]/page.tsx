import { notFound, redirect } from "next/navigation";
import { EventScreen } from "@/features/events/EventScreen";
import { loadEventScreen } from "@/features/events/setup";
import { requireEventAccess } from "@/server/auth/event-access";

export const metadata = { title: "Edit event" };

/** Dashboard, an event being edited. Design file: EventSetup.dc.html. */
export default async function EditEventPage(props: { params: Promise<{ site: string; id: string }> }) {
  const { site: slug, id } = await props.params;
  const access = await requireEventAccess(slug, id);
  if (access.kind === "cohost") redirect(`/co-host/${access.site.slug}/${access.eventId}`);
  const screen = await loadEventScreen(access);
  if (!screen) notFound();
  return <EventScreen key={screen.id} {...screen} />;
}
