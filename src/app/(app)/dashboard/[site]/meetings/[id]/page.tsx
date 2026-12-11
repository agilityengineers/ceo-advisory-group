import { notFound } from "next/navigation";
import { MeetingScreen } from "@/features/meetings/MeetingScreen";
import { loadSetupParts } from "@/features/meetings/setup";
import { loadMeeting } from "@/features/meetings/store";
import { requireSiteAccess } from "@/server/auth/guards";

export const metadata = { title: "Edit group meeting page" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Dashboard, a group meeting page being edited. Design file: MeetingSetup.dc.html. */
export default async function EditMeetingPage(props: { params: Promise<{ site: string; id: string }> }) {
  const { site: slug, id } = await props.params;
  const context = await requireSiteAccess(slug, "meetings.edit");
  if (!UUID.test(id)) notFound();
  const meeting = await loadMeeting(context.site.id, id);
  if (!meeting) notFound();
  const parts = await loadSetupParts(context, meeting.id);
  return (
    <MeetingScreen
      key={meeting.id}
      {...parts}
      id={meeting.id}
      status={meeting.status}
      liveSlug={meeting.liveSlug}
      hasChanges={meeting.hasChanges}
      doc={meeting.draft}
    />
  );
}
