import { notFound, redirect } from "next/navigation";
import { loadSignupsScreen } from "@/features/events/setup";
import { SignupsScreen } from "@/features/events/SignupsScreen";
import { requireEventAccess } from "@/server/auth/event-access";

export const metadata = { title: "Event sign-ups" };

/** Dashboard, an event's sign-ups. */
export default async function EventSignupsPage(props: { params: Promise<{ site: string; id: string }> }) {
  const { site: slug, id } = await props.params;
  const access = await requireEventAccess(slug, id);
  if (access.kind === "cohost") redirect(`/co-host/${access.site.slug}/${access.eventId}/sign-ups`);
  const screen = await loadSignupsScreen(access);
  if (!screen) notFound();
  return <SignupsScreen {...screen} />;
}
