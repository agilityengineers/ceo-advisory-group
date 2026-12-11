import Link from "next/link";
import { notFound } from "next/navigation";
import { publicOrigin } from "@/features/front-page/metadata";
import { loadFrontPageView, previewLinks } from "@/features/front-page/view";
import "@/features/front-page/preview.css";
import { MeetingPage } from "@/features/meetings/MeetingPage";
import { loadMeetingSpeaker } from "@/features/meetings/speaker";
import { loadMeetingPreview } from "@/features/meetings/store";
import { requireSiteAccess } from "@/server/auth/guards";
import { programPdfHref } from "@/server/program-pdfs";

export const metadata = { title: "Preview of your meeting page" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The draft of a group meeting page, for the people who may edit it. It
 * lives on the app's own address behind sign-in: a visitor on the site's
 * address only ever gets the published copy.
 */
export default async function MeetingPreviewPage(props: { params: Promise<{ site: string; id: string }> }) {
  const { site: slug, id } = await props.params;
  const context = await requireSiteAccess(slug, "meetings.edit");
  if (!UUID.test(id)) notFound();
  const { site } = context;
  const meeting = await loadMeetingPreview(site, id);
  if (!meeting) notFound();

  const links = previewLinks(site.slug, await publicOrigin(site));
  const [{ view }, pdfHref, speaker] = await Promise.all([
    loadFrontPageView(site, "published", links, { articles: false }),
    meeting.program.hasProgram ? programPdfHref(site.id, meeting.program.id) : null,
    context.features.isOn("speakers") ? loadMeetingSpeaker(site.id, meeting.id) : null,
  ]);

  return (
    <>
      <div className="preview-bar" role="region" aria-label="Preview">
        <span>
          <strong>Preview of your draft.</strong> Visitors see this only after you publish.
        </span>
        <Link href={`/dashboard/${site.slug}/meetings/${meeting.id}`}>Back to the meeting page settings</Link>
      </div>
      <MeetingPage view={view} meeting={meeting} timeZone={site.timeZone} pdfHref={pdfHref} speaker={speaker} preview />
    </>
  );
}
