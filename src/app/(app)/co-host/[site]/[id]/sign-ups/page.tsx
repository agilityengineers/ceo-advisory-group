import { notFound, redirect } from "next/navigation";
import { loadSignupsScreen } from "@/features/events/setup";
import { SignupsScreen } from "@/features/events/SignupsScreen";
import { requireEventAccess } from "@/server/auth/event-access";

export const metadata = { title: "Event sign-ups" };

/** The sign-ups of an event a chair from another group co-hosts. */
export default async function CoHostSignupsPage(props: { params: Promise<{ site: string; id: string }> }) {
  const { site: slug, id } = await props.params;
  const access = await requireEventAccess(slug, id);
  if (access.kind === "member") redirect(`/dashboard/${access.site.slug}/events/${access.eventId}/sign-ups`);
  const screen = await loadSignupsScreen(access);
  if (!screen) notFound();
  return <SignupsScreen {...screen} />;
}
