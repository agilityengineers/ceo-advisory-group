import "server-only";
import { chairLink } from "@/features/chair-page/links";
import { loadFrontPageView, type PageLinks } from "@/features/front-page/view";
import { speakersForEvent } from "@/features/speakers/store";
import type { SiteFeatures } from "@/server/features";
import type { SiteRecord } from "@/server/tenancy/sites";
import { loadPublicChairs } from "@/features/front-page/chairs";
import { loadEventHosts } from "./hosts";
import type { PublicEvent } from "./store";
import { sessionSpeakerIds, type PageContext } from "./view";

/**
 * Everything an event page needs besides the event: the site's look and
 * footer, who hosts it, and the chairs and speaker pages its sessions
 * name. Speaker pages show only while Speaker pages is switched on;
 * partners only while Event partners is.
 */
export async function loadEventPageParts(site: SiteRecord, features: SiteFeatures, event: PublicEvent, links: PageLinks, now: Date = new Date()) {
  const chairPageOn = features.isOn("chair_page");
  const linkOptions = { chairPageOn, origin: links.siteOrigin };
  const [{ view }, hosts, chairs, speakers] = await Promise.all([
    loadFrontPageView(site, "published", links, { articles: false }),
    loadEventHosts(site, event, linkOptions),
    loadPublicChairs(site.id),
    features.isOn("speakers") ? speakersForEvent(site, event.id, sessionSpeakerIds(event.doc), now) : null,
  ]);
  const context: PageContext = {
    siteName: site.name,
    chairs: chairs.flatMap((chair) => (chair.memberId ? [{ memberId: chair.memberId, name: chair.name, title: chair.title, about: chairLink(chair, linkOptions) }] : [])),
    pages: speakers?.cards ?? new Map(),
    attached: speakers?.attached ?? [],
    groups: event.groups,
    partnersOn: features.isOn("event_partners"),
  };
  return { view, hosts, context };
}
