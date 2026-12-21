import { notFound } from "next/navigation";
import { freePageName } from "@/features/chair-page/rules";
import { MeetingScreen } from "@/features/meetings/MeetingScreen";
import { groupNameFor, startingDoc, startingRecipients, suggestSlug } from "@/features/meetings/rules";
import { loadSetupParts } from "@/features/meetings/setup";
import { requireSiteAccess } from "@/server/auth/guards";

export const metadata = { title: "New group meeting page" };

/** Dashboard, New group meeting page. Design file: MeetingSetup.dc.html. */
export default async function NewMeetingPage(props: { params: Promise<{ site: string }> }) {
  const { site: slug } = await props.params;
  const context = await requireSiteAccess(slug, "meetings.edit");
  const parts = await loadSetupParts(context, null);
  const first = parts.programs[0];
  if (!first) notFound();
  // A new page belongs to the first group of its type, and its requests go to that group's chairs.
  const group = parts.groups.find((candidate) => candidate.programId === first.id) ?? null;
  const doc = startingDoc(
    first,
    startingRecipients(parts.recipients, group),
    group?.id ?? "",
  );
  // The suggested name follows the group, the type and the date until the chair types one.
  doc.slug = freePageName(suggestSlug(first, "", groupNameFor(parts.groups, doc)), new Set(parts.takenSlugs));
  return <MeetingScreen {...parts} id={null} status="draft" liveSlug="" hasChanges={false} doc={doc} />;
}
