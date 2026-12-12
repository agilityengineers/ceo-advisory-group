import "server-only";
import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { env } from "@/server/env";
import * as schema from "./schema";
import { logWarning } from "@/server/log";

/**
 * Two doors into the database.
 *
 * `siteDb(siteId, fn)` is the door feature code uses. It runs `fn` in a
 * transaction that is locked to one site by row-level security, so a
 * forgotten filter cannot leak another site's rows.
 *
 * `eventDb(siteId, eventId, fn)` is narrower still: one event of one
 * site, for a chair from another group who co-hosts it.
 *
 * `advisorDb(siteId, advisorId, userId, fn)` is a Trusted Advisor's own
 * door: their own profile and the files they uploaded, nothing else.
 *
 * `platformDb()` is the unlocked door. It is for the few things that must
 * cross sites: working out which site an address belongs to, loading the
 * signed-in person's memberships, and the super admin's screens. ESLint
 * refuses to import it outside `src/server` and `src/features/admin`.
 */

type Schema = typeof schema;
export type Db = NodePgDatabase<Schema>;
export type SiteTx = Parameters<Parameters<Db["transaction"]>[0]>[0];

const globalForDb = globalThis as unknown as { cagPool?: Pool; cagDb?: Db };

function pool(): Pool {
  if (!globalForDb.cagPool) {
    const created = new Pool({
      connectionString: env().DATABASE_URL,
      max: 10,
      // Autoscale pauses the app between requests and the database drops
      // idle connections, so do not hold them long.
      idleTimeoutMillis: 10_000,
    });
    // A dropped idle connection must not crash the process.
    created.on("error", (error) => {
      logWarning("Database connection was closed", error);
    });
    globalForDb.cagPool = created;
  }
  return globalForDb.cagPool;
}

export function platformDb(): Db {
  if (!globalForDb.cagDb) {
    globalForDb.cagDb = drizzle(pool(), { schema });
  }
  return globalForDb.cagDb;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function siteDb<T>(siteId: string, fn: (tx: SiteTx) => Promise<T>): Promise<T> {
  if (!UUID.test(siteId)) {
    throw new Error("siteDb needs a site id.");
  }
  return platformDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.site_id', ${siteId}, true)`);
    await tx.execute(sql`set local role app_site`);
    return fn(tx);
  });
}

/**
 * The door for a chair from another group who co-hosts one event. Locked
 * to the site and to that one event: the database lets it see the event,
 * its co-hosts, its sign-ups and its speakers, and nothing else of the
 * site. See drizzle/0012_step8_events_rls.sql.
 */
export async function eventDb<T>(siteId: string, eventId: string, fn: (tx: SiteTx) => Promise<T>): Promise<T> {
  if (!UUID.test(siteId) || !UUID.test(eventId)) {
    throw new Error("eventDb needs a site id and an event id.");
  }
  return platformDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.site_id', ${siteId}, true)`);
    await tx.execute(sql`select set_config('app.event_id', ${eventId}, true)`);
    await tx.execute(sql`set local role app_event`);
    return fn(tx);
  });
}

/**
 * The door for a Trusted Advisor working on their own profile. Locked to
 * the site, to that one advisor's row and to the files the advisor
 * uploaded: no other advisor, no leads, no settings. See
 * drizzle/0014_step9_trusted_advisors_rls.sql.
 */
export async function advisorDb<T>(siteId: string, advisorId: string, userId: string, fn: (tx: SiteTx) => Promise<T>): Promise<T> {
  if (!UUID.test(siteId) || !UUID.test(advisorId) || !UUID.test(userId)) {
    throw new Error("advisorDb needs a site id, an advisor id and a user id.");
  }
  return platformDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.site_id', ${siteId}, true)`);
    await tx.execute(sql`select set_config('app.advisor_id', ${advisorId}, true)`);
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`);
    await tx.execute(sql`set local role app_advisor`);
    return fn(tx);
  });
}

/** Closes the pool. Tests and scripts call this so the process can exit. */
export async function closeDb() {
  const existing = globalForDb.cagPool;
  globalForDb.cagPool = undefined;
  globalForDb.cagDb = undefined;
  if (existing) await existing.end();
}

export { schema };
