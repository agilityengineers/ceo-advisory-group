import "server-only";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { schema, siteDb } from "@/server/db/client";
import { getSiteFeatures, type SiteFeatures } from "@/server/features";
import { findSiteBySlug, type SiteRecord } from "@/server/tenancy/sites";
import { makeSiteContext, NotAllowedError, requireViewer, type SiteContext } from "./guards";
import { getViewer, type Viewer } from "./viewer";

/**
 * Who may work on one event.
 *
 * Two kinds of people: a member of the host site who may edit its events
 * (Events switched on, `events.edit` held), and a chair from another
 * group who accepted an invitation to co-host this one event. A co-host
 * gets this event and nothing else: they are not a member of the site,
 * so every other page and action still refuses them, and their database
 * door (`eventDb`) only opens onto this event's rows.
 */

export type EventAccess = {
  viewer: Viewer;
  site: SiteRecord;
  features: SiteFeatures;
  eventId: string;
  kind: "member" | "cohost";
  /** The host site's chair, co-chair or the super admin: may invite and remove co-hosts. */
  isChair: boolean;
  /** The co-host's own invitation row, for a co-host. */
  hostId: string | null;
  /** The member's context on the host site, for a member. */
  context: SiteContext | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/** The co-host row that lets this person in, if they accepted one for this event. */
async function acceptedGrant(viewer: Viewer, siteId: string, eventId: string): Promise<string | null> {
  const rows = await siteDb(siteId, (tx) =>
    tx
      .select({ id: schema.eventHosts.id })
      .from(schema.eventHosts)
      .where(and(eq(schema.eventHosts.eventId, eventId), eq(schema.eventHosts.userId, viewer.userId), eq(schema.eventHosts.status, "accepted")))
      .limit(1),
  );
  return rows[0]?.id ?? null;
}

async function eventOnSite(siteId: string, eventId: string): Promise<boolean> {
  const rows = await siteDb(siteId, (tx) => tx.select({ id: schema.events.id }).from(schema.events).where(eq(schema.events.id, eventId)).limit(1));
  return rows.length > 0;
}

/** The rules on their own, for the tests: who gets in, as what. */
export async function resolveEventAccess(viewer: Viewer, siteSlug: string, eventId: string): Promise<EventAccess | null> {
  if (!SLUG.test(siteSlug) || !UUID.test(eventId)) return null;
  const site = await findSiteBySlug(siteSlug);
  if (!site || site.status !== "active") return null;
  const features = await getSiteFeatures(site.id);
  if (!features.isOn("events")) return null;
  if (!(await eventOnSite(site.id, eventId))) return null;

  const base = { viewer, site, features, eventId };
  if (viewer.isSuperAdmin || viewer.memberships.some((membership) => membership.siteId === site.id)) {
    const context = makeSiteContext(viewer, site, features);
    if (context?.can("events.edit")) return { ...base, kind: "member", isChair: context.actsAsChair, hostId: null, context };
  }
  const hostId = await acceptedGrant(viewer, site.id, eventId);
  return hostId ? { ...base, kind: "cohost", isChair: false, hostId, context: null } : null;
}

/** For event pages: anyone else gets "not found". */
export async function requireEventAccess(siteSlug: string, eventId: string): Promise<EventAccess> {
  const viewer = await requireViewer();
  const access = await resolveEventAccess(viewer, siteSlug, eventId);
  if (!access) notFound();
  return access;
}

/** For event actions: the same checks, throwing instead. */
export async function assertEventAccess(siteSlug: string, eventId: string): Promise<EventAccess> {
  const viewer = await getViewer();
  if (!viewer) throw new NotAllowedError("Sign in to continue.");
  const access = await resolveEventAccess(viewer, siteSlug, eventId);
  if (!access) throw new NotAllowedError();
  return access;
}
