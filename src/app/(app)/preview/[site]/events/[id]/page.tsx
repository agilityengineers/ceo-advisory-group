import Link from "next/link";
import { notFound } from "next/navigation";
import { EventPage } from "@/features/events/EventPage";
import { loadEventPageParts } from "@/features/events/page";
import { eventBase } from "@/features/events/setup";
import { loadEventPreview } from "@/features/events/store";
import { publicOrigin } from "@/features/front-page/metadata";
import { previewLinks } from "@/features/front-page/view";
import "@/features/front-page/preview.css";
import { requireEventAccess } from "@/server/auth/event-access";

export const metadata = { title: "Preview of your event page" };

/**
 * The draft of an event page, for the people who may edit it: the site's
 * own people and the event's co-hosts. It lives on the app's own address
 * behind sign-in; a visitor on the site's address only ever gets the
 * published copy. It shows only what the page would show visitors.
 */
export default async function EventPreviewPage(props: { params: Promise<{ site: string; id: string }> }) {
  const { site: slug, id } = await props.params;
  const access = await requireEventAccess(slug, id);
  const { site, features } = access;
  const event = await loadEventPreview(site, access.eventId);
  if (!event) notFound();
  const origin = await publicOrigin(site);
  // A co-host cannot open the site's other previews, so the site's own pages are linked as visitors see them.
  const links =
    access.kind === "member"
      ? previewLinks(site.slug, origin)
      : { siteOrigin: origin, home: `${origin}/`, interview: `${origin}/interview`, contact: `${origin}/contact`, terms: `${origin}/terms`, privacy: `${origin}/privacy`, login: "/admin" };
  const { view, hosts, context } = await loadEventPageParts(site, features, event, links);
  return (
    <>
      <div className="preview-bar" role="region" aria-label="Preview">
        <span>
          <strong>Preview of your draft.</strong> Visitors see this only after you publish.
        </span>
        <Link href={`${eventBase(site.slug, access.kind)}/${event.id}`}>Back to the event settings</Link>
      </div>
      <EventPage view={view} event={event} hosts={hosts} context={context} timeZone={site.timeZone} preview />
    </>
  );
}
