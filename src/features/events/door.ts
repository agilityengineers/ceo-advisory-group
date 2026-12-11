import "server-only";
import { eventDb, siteDb, type SiteTx } from "@/server/db/client";
import type { EventAccess } from "@/server/auth/event-access";

/**
 * The way into the database for work on one event.
 *
 * A member of the host site uses the site's door, like everywhere else. A
 * co-host from another group uses the event's own door, which the
 * database locks to that one event: whatever a query asks for, it can
 * only ever see that event's rows.
 */
export type EventDoor = {
  siteId: string;
  /** Set for a co-host: the one event the door opens onto. */
  eventId: string | null;
  run<T>(fn: (tx: SiteTx) => Promise<T>): Promise<T>;
};

export function siteDoor(siteId: string): EventDoor {
  return { siteId, eventId: null, run: (fn) => siteDb(siteId, fn) };
}

export function coHostDoor(siteId: string, eventId: string): EventDoor {
  return { siteId, eventId, run: (fn) => eventDb(siteId, eventId, fn) };
}

export function doorFor(access: Pick<EventAccess, "kind" | "site" | "eventId">): EventDoor {
  return access.kind === "member" ? siteDoor(access.site.id) : coHostDoor(access.site.id, access.eventId);
}
