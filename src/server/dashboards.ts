import "server-only";
import { asc, eq } from "drizzle-orm";
import { addStartingQuestions } from "@/server/dashboard-invitations";
import { platformDb, schema } from "@/server/db/client";
import { isUniqueViolation } from "@/server/db/errors";
import { logError, logWarning } from "@/server/log";
import { stripPort } from "@/server/tenancy/host";

/**
 * Dashboards, as the rest of the platform needs to know them: which one an
 * address belongs to, and the one the platform starts with. The super
 * admin's side of them is in src/features/admin/dashboards/.
 */

/** Chair Dashboard, as drawn. The first address is its main one. */
const STARTING_DASHBOARDS = [
  {
    key: "chair",
    role: "chair",
    name: "Chair Dashboard",
    madeFor: "Chairs of peer groups",
    addresses: ["chair-dashboard.com", "chairdashboard.com"],
  },
] as const;

/**
 * Adds the dashboards the platform starts with, once and switched off. An
 * edit by the super admin is never undone: a dashboard that is already
 * here is left alone, its addresses included.
 */
export async function ensureStartingDashboards() {
  const db = platformDb();
  for (const { addresses, ...dashboard } of STARTING_DASHBOARDS) {
    const [made] = await db.insert(schema.dashboards).values(dashboard).onConflictDoNothing({ target: schema.dashboards.key }).returning({ id: schema.dashboards.id });
    if (!made) continue;
    await addStartingQuestions(made.id);
    let isMain = true;
    for (const hostname of addresses) {
      try {
        await db.insert(schema.dashboardAddresses).values({ dashboardId: made.id, hostname, isMain });
        isMain = false;
      } catch (error) {
        // A chair's site holds it already. That must not stop a publish.
        if (!isUniqueViolation(error)) throw error;
        logWarning(`${dashboard.name} could not have ${hostname}: a site already uses it`);
      }
    }
  }
}

export type DashboardAtHost = {
  dashboard: { id: string; key: string; name: string; enabled: boolean };
  /** The connected address its pages are listed under. Null while the main address is not connected. */
  mainAddress: string | null;
  /** The visitor used the main address itself. */
  isMain: boolean;
};

/** Kept on the process, not in this file: the request proxy has its own copy of the file, and must see a change at once too. */
const known = globalThis as unknown as { cagDashboardAddresses?: { byHost: Map<string, DashboardAtHost>; at: number } };
const TTL_MS = 30_000;

/**
 * Every connected address of every dashboard, read together: there are a
 * handful, and the request proxy asks about each address it does not know.
 */
async function connectedAddresses(): Promise<Map<string, DashboardAtHost>> {
  const last = known.cagDashboardAddresses;
  if (last && Date.now() - last.at < TTL_MS) return last.byHost;
  let byHost = last?.byHost ?? new Map<string, DashboardAtHost>();
  try {
    const rows = await platformDb()
      .select({
        hostname: schema.dashboardAddresses.hostname,
        isMain: schema.dashboardAddresses.isMain,
        id: schema.dashboards.id,
        key: schema.dashboards.key,
        name: schema.dashboards.name,
        enabled: schema.dashboards.enabled,
      })
      .from(schema.dashboardAddresses)
      .innerJoin(schema.dashboards, eq(schema.dashboards.id, schema.dashboardAddresses.dashboardId))
      .where(eq(schema.dashboardAddresses.status, "active"))
      .orderBy(asc(schema.dashboardAddresses.hostname));
    byHost = new Map();
    for (const { hostname, isMain, ...dashboard } of rows) {
      const mainAddress = rows.find((row) => row.id === dashboard.id && row.isMain)?.hostname ?? null;
      byHost.set(hostname, { dashboard, mainAddress, isMain });
    }
  } catch (error) {
    // Every chair site's visitors pass through here: a failed look must not
    // stop them, so what was last known stands until the next try.
    logError("Looking up the dashboards' addresses", error);
  }
  known.cagDashboardAddresses = { byHost, at: Date.now() };
  return byHost;
}

/** The dashboard a connected address belongs to, switched on or not. Null for every other address. */
export async function findDashboardByHost(host: string): Promise<DashboardAtHost | null> {
  const bare = stripPort(host);
  return bare ? ((await connectedAddresses()).get(bare) ?? null) : null;
}

/**
 * Where a dashboard's spare address sends a visitor for good: the same
 * path on its main address. Null when the visitor should stay: any other
 * address, the main one itself, a dashboard that is switched off, and one
 * whose main address is not connected yet.
 */
export async function spareAddressTarget(host: string): Promise<string | null> {
  const found = await findDashboardByHost(host);
  if (!found || !found.dashboard.enabled || found.isMain || !found.mainAddress) return null;
  const port = host.slice(stripPort(host).length);
  return `${found.mainAddress}${port}`;
}

/**
 * The key of the dashboard whose landing page an address shows: the main
 * address of one that is switched on. Null for every other address.
 */
export async function dashboardPageAt(host: string): Promise<string | null> {
  const found = await findDashboardByHost(host);
  return found?.isMain && found.dashboard.enabled ? found.dashboard.key : null;
}

/** Call after a dashboard or its addresses change so the next request sees it. */
export function forgetDashboardCache() {
  known.cagDashboardAddresses = undefined;
}
