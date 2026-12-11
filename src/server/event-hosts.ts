import "server-only";
import { and, eq, or } from "drizzle-orm";
import { readDoc, shortDates } from "@/features/events/rules";
import { recordAudit } from "@/server/audit";
import type { Viewer } from "@/server/auth/viewer";
import { platformDb, schema, siteDb } from "@/server/db/client";
import { getSiteFeatures } from "@/server/features";

/**
 * Co-hosting seen from the co-host's side: the invitations waiting for
 * their email address and the events they co-host, across every host
 * site. This is the only place that looks across sites for them, and it
 * reads only their own co-host rows and the name and dates of each event.
 */

export class CoHostError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CoHostError";
  }
}

export type CoHostItem = {
  hostId: string;
  siteSlug: string;
  siteName: string;
  eventId: string;
  eventName: string;
  /** "Mar 12, 2026", or "Mar 12 to Mar 13, 2026". */
  dates: string;
};

export type CoHosting = { invitations: CoHostItem[]; events: CoHostItem[] };

export async function loadCoHosting(viewer: Pick<Viewer, "userId" | "email">): Promise<CoHosting> {
  const rows = await platformDb()
    .select({
      hostId: schema.eventHosts.id,
      status: schema.eventHosts.status,
      eventId: schema.events.id,
      eventStatus: schema.events.status,
      draft: schema.events.draft,
      published: schema.events.published,
      siteId: schema.sites.id,
      siteSlug: schema.sites.slug,
      siteName: schema.sites.name,
      siteStatus: schema.sites.status,
    })
    .from(schema.eventHosts)
    .innerJoin(schema.events, eq(schema.events.id, schema.eventHosts.eventId))
    .innerJoin(schema.sites, eq(schema.sites.id, schema.eventHosts.siteId))
    .where(
      or(
        and(eq(schema.eventHosts.userId, viewer.userId), eq(schema.eventHosts.status, "accepted")),
        and(eq(schema.eventHosts.email, viewer.email.toLowerCase()), eq(schema.eventHosts.status, "pending")),
      ),
    );
  const open = new Map<string, boolean>();
  for (const row of rows) {
    if (!open.has(row.siteId)) open.set(row.siteId, row.siteStatus === "active" && (await getSiteFeatures(row.siteId)).isOn("events"));
  }
  const items = rows
    .filter((row) => open.get(row.siteId))
    .map((row) => {
      const doc = readDoc(row.eventStatus === "published" ? row.published : row.draft);
      return {
        status: row.status,
        item: {
          hostId: row.hostId,
          siteSlug: row.siteSlug,
          siteName: row.siteName,
          eventId: row.eventId,
          eventName: doc.name || "Untitled event",
          dates: shortDates(doc),
          sort: doc.startDate || "9999",
        },
      };
    })
    .sort((a, b) => a.item.sort.localeCompare(b.item.sort));
  const strip = ({ sort, ...item }: CoHostItem & { sort: string }): CoHostItem => (void sort, item);
  return {
    invitations: items.filter((entry) => entry.status === "pending").map((entry) => strip(entry.item)),
    events: items.filter((entry) => entry.status === "accepted").map((entry) => strip(entry.item)),
  };
}

const CLOSED = "That invitation is no longer open. Ask the host to send it again.";

async function pendingFor(viewer: Pick<Viewer, "email">, hostId: string) {
  const rows = await platformDb()
    .select({ host: schema.eventHosts, siteSlug: schema.sites.slug, siteName: schema.sites.name })
    .from(schema.eventHosts)
    .innerJoin(schema.sites, eq(schema.sites.id, schema.eventHosts.siteId))
    .where(eq(schema.eventHosts.id, hostId))
    .limit(1);
  const found = rows[0];
  // Only the person it was sent to can answer it.
  if (!found || found.host.status !== "pending" || found.host.email !== viewer.email.toLowerCase()) throw new CoHostError(CLOSED);
  return found;
}

/** The name a co-host goes by: their own chair profile's, where they are a chair, else their account's. */
async function ownName(viewer: Viewer, home: { siteId: string; memberId: string } | null): Promise<string> {
  if (!home) return viewer.name;
  const rows = await siteDb(home.siteId, (tx) =>
    tx
      .select({ first: schema.chairProfiles.firstName, last: schema.chairProfiles.lastName })
      .from(schema.chairProfiles)
      .where(eq(schema.chairProfiles.memberId, home.memberId))
      .limit(1),
  );
  return [rows[0]?.first, rows[0]?.last].filter(Boolean).join(" ").trim() || viewer.name;
}

/**
 * Accepts an invitation to co-host: the one event opens to this person,
 * and nothing else of the host site does. Someone who already belongs to
 * the host site works on its events from their own dashboard instead.
 */
export async function acceptCoHost(viewer: Viewer, hostId: string): Promise<{ siteSlug: string; eventId: string }> {
  const { host, siteSlug, siteName } = await pendingFor(viewer, hostId);
  if (viewer.memberships.some((membership) => membership.siteId === host.siteId)) {
    throw new CoHostError(`You are already part of ${siteName}. Open the event from your own dashboard.`);
  }
  const chairOf = viewer.memberships.find((membership) => membership.role === "chair" || membership.role === "co_chair");
  const home = chairOf ? { siteId: chairOf.siteId, memberId: chairOf.memberId } : null;
  const name = await ownName(viewer, home);
  await siteDb(host.siteId, async (tx) => {
    const updated = await tx
      .update(schema.eventHosts)
      .set({ status: "accepted", userId: viewer.userId, name, homeSiteId: home?.siteId ?? null, homeMemberId: home?.memberId ?? null, acceptedAt: new Date(), endedAt: null })
      .where(and(eq(schema.eventHosts.id, host.id), eq(schema.eventHosts.status, "pending")))
      .returning({ id: schema.eventHosts.id });
    if (updated.length === 0) throw new CoHostError(CLOSED);
    await recordAudit({ siteId: host.siteId, actorUserId: viewer.userId, action: "event.cohost_accepted", targetType: "event", targetId: host.eventId, metadata: { hostId: host.id } }, tx);
  });
  return { siteSlug, eventId: host.eventId };
}

export async function declineCoHost(viewer: Viewer, hostId: string): Promise<void> {
  const { host } = await pendingFor(viewer, hostId);
  await siteDb(host.siteId, async (tx) => {
    await tx
      .update(schema.eventHosts)
      .set({ status: "declined", endedAt: new Date() })
      .where(and(eq(schema.eventHosts.id, host.id), eq(schema.eventHosts.status, "pending")));
    await recordAudit({ siteId: host.siteId, actorUserId: viewer.userId, action: "event.cohost_declined", targetType: "event", targetId: host.eventId, metadata: { hostId: host.id } }, tx);
  });
}
