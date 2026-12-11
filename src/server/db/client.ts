import "server-only";
import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { env } from "@/server/env";
import * as schema from "./schema";

/**
 * Two doors into the database.
 *
 * `siteDb(siteId, fn)` is the door feature code uses. It runs `fn` in a
 * transaction that is locked to one site by row-level security, so a
 * forgotten filter cannot leak another site's rows.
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
      console.warn("Database connection was closed:", error.message);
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

/** Closes the pool. Tests and scripts call this so the process can exit. */
export async function closeDb() {
  const existing = globalForDb.cagPool;
  globalForDb.cagPool = undefined;
  globalForDb.cagDb = undefined;
  if (existing) await existing.end();
}

export { schema };
