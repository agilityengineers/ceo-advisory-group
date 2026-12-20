import "server-only";
import { publicOrigin } from "@/features/front-page/metadata";
import { timeZoneLabel } from "@/features/time/zones";
import type { EventAccess } from "@/server/auth/event-access";
import type { SiteContext } from "@/server/auth/guards";
import { primaryAddress } from "@/server/tenancy/sites";
import { doorFor, siteDoor } from "./door";
import { startingDoc } from "./rules";
import { listSignups, loadEditorChoices, loadEventSetup } from "./store";

/** Where an event's screens live: the site's dashboard for its own people, the co-host's frame for a co-host. */
export function eventBase(siteSlug: string, mode: "member" | "cohost"): string {
  return mode === "member" ? `/dashboard/${siteSlug}/events` : `/co-host/${siteSlug}`;
}

async function shared(site: SiteContext["site"]) {
  const [address, siteOrigin] = await Promise.all([primaryAddress(site), publicOrigin(site)]);
  return { slug: site.slug, address, siteOrigin, timeZoneLabel: timeZoneLabel(site.timeZone) };
}

/** Everything the editor needs for a new event. Only the site's own people make one. */
export async function loadNewEventScreen(context: SiteContext) {
  const door = siteDoor(context.site.id);
  const [parts, choices] = await Promise.all([shared(context.site), loadEditorChoices(door)]);
  const doc = startingDoc(
    choices.chairs.map((chair) => chair.memberId),
    choices.assistants.flatMap((person) => (person.startsTicked ? [person.memberId] : [])),
  );
  return {
    ...parts,
    base: eventBase(context.site.slug, "member"),
    mode: "member" as const,
    isChair: context.isChair,
    id: null,
    status: "draft" as const,
    liveSlug: "",
    hasChanges: false,
    doc,
    chairs: choices.chairs,
    assistants: choices.assistants,
    groups: choices.groups,
    speakers: context.features.isOn("speakers") ? choices.speakers : [],
    coHosts: [],
    ownHostId: null,
    counts: { confirmed: 0, requested: 0, waitlist: 0 },
    partnersOn: context.features.isOn("event_partners"),
    suggestName: true,
  };
}

/** Everything the editor needs for an event, for a member or a co-host, read through their own door. */
export async function loadEventScreen(access: EventAccess) {
  const door = doorFor(access);
  const [parts, choices, setup] = await Promise.all([shared(access.site), loadEditorChoices(door), loadEventSetup(door, access.eventId)]);
  if (!setup) return null;
  return {
    ...parts,
    base: eventBase(access.site.slug, access.kind),
    mode: access.kind,
    isChair: access.isChair,
    id: setup.id,
    status: setup.status,
    liveSlug: setup.liveSlug,
    hasChanges: setup.hasChanges,
    doc: setup.draft,
    chairs: choices.chairs,
    assistants: choices.assistants,
    groups: choices.groups,
    speakers: access.features.isOn("speakers") ? choices.speakers : [],
    coHosts: setup.coHosts,
    ownHostId: access.hostId,
    counts: setup.counts,
    partnersOn: access.features.isOn("event_partners"),
  };
}

export async function loadSignupsScreen(access: EventAccess) {
  const list = await listSignups(doorFor(access), access.eventId);
  if (!list) return null;
  const base = eventBase(access.site.slug, access.kind);
  return {
    slug: access.site.slug,
    eventId: access.eventId,
    editHref: `${base}/${access.eventId}`,
    listHref: access.kind === "member" ? base : null,
    list,
    timeZone: access.site.timeZone,
  };
}
