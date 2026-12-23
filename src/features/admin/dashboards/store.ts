import "server-only";
import { asc, eq } from "drizzle-orm";
import { recordAudit } from "@/server/audit";
import { NotAllowedError } from "@/server/auth/guards";
import type { Viewer } from "@/server/auth/viewer";
import { forgetDashboardCache } from "@/server/dashboards";
import { platformDb, schema } from "@/server/db/client";
import { isUniqueViolation } from "@/server/db/errors";
import { DomainError, domainsAvailable, parseDashboardAddress, recordsFor, removeFromProvider, stageForRecord } from "@/server/domains";
import { logWarning } from "@/server/log";
import { domainProvider, DomainProviderError, type ProviderHostname } from "@/server/services/domains";
import { dashboardKey, dashboardSchema, mainAddressProblem, type AddressView, type DashboardInput, type DashboardView } from "./rules";

/**
 * The super admin's dashboards and their addresses. Every function checks
 * for the super admin itself, whatever the page or action already checked.
 */

/** Something the super admin can put right. `field` is the form field it is about. */
export class DashboardError extends Error {
  constructor(
    message: string,
    readonly field: "name" | "address" | "label" | "kind" | "choices" | "from" | null = null,
  ) {
    super(message);
    this.name = "DashboardError";
  }
}

type AddressRow = typeof schema.dashboardAddresses.$inferSelect;

function superAdminOnly(actor: Viewer) {
  if (!actor.isSuperAdmin) throw new NotAllowedError();
}

function toAddressView(row: AddressRow): AddressView {
  const cname = row.records.find((record) => record.type === "CNAME");
  const status = cname?.status ?? (row.status === "active" ? "connected" : "waiting");
  return {
    id: row.id,
    hostname: row.hostname,
    isMain: row.isMain,
    status,
    stage: stageForRecord({ status, stage: cname?.stage }),
    detail: cname?.detail ?? null,
    records: row.records.map((record) => ({ type: record.type === "TXT" ? "TXT" : "CNAME", name: record.name, value: record.value })),
    lastCheckedAt: row.lastCheckedAt?.toISOString() ?? null,
  };
}

/** Every dashboard with its addresses, the main one first. */
export async function loadDashboards(actor: Viewer): Promise<DashboardView[]> {
  superAdminOnly(actor);
  const db = platformDb();
  const [dashboards, addresses] = await Promise.all([
    db.select().from(schema.dashboards).orderBy(asc(schema.dashboards.createdAt), asc(schema.dashboards.name)),
    db.select().from(schema.dashboardAddresses).orderBy(asc(schema.dashboardAddresses.createdAt), asc(schema.dashboardAddresses.hostname)),
  ]);
  return dashboards.map((row) => ({
    id: row.id,
    key: row.key,
    name: row.name,
    madeFor: row.madeFor,
    later: row.role === null,
    published: row.landingPublished !== null,
    on: row.enabled,
    listed: row.searchListed,
    addresses: addresses
      .filter((address) => address.dashboardId === row.id)
      .sort((a, b) => Number(b.isMain) - Number(a.isMain))
      .map(toAddressView),
  }));
}

function refuseTakenName(others: { name: string }[], name: string) {
  if (others.some((other) => other.name.toLowerCase() === name.toLowerCase())) throw new DashboardError("There is already a dashboard with that name.", "name");
}

/** "Add a dashboard": a name held for later. It has no address and cannot be switched on until it serves somebody. */
export async function createDashboard(actor: Viewer, input: DashboardInput): Promise<string> {
  superAdminOnly(actor);
  const clean = dashboardSchema.parse(input);
  const db = platformDb();
  const existing = await db.select().from(schema.dashboards);
  refuseTakenName(existing, clean.name);
  const key = dashboardKey(clean.name, existing.map((row) => row.key));
  const [made] = await db.insert(schema.dashboards).values({ key, ...clean, updatedByUserId: actor.userId }).returning({ id: schema.dashboards.id });
  await recordAudit({ actorUserId: actor.userId, action: "dashboard.added", targetType: "dashboard", targetId: made.id, metadata: { name: clean.name } });
  return key;
}

async function findDashboard(id: string) {
  const all = await platformDb().select().from(schema.dashboards);
  const row = all.find((dashboard) => dashboard.id === id);
  if (!row) throw new DashboardError("That dashboard no longer exists.");
  return { row, others: all.filter((dashboard) => dashboard.id !== id) };
}

export async function saveDashboard(actor: Viewer, id: string, input: DashboardInput): Promise<void> {
  superAdminOnly(actor);
  const clean = dashboardSchema.parse(input);
  const { row: before, others } = await findDashboard(id);
  refuseTakenName(others, clean.name);
  await platformDb().update(schema.dashboards).set({ ...clean, updatedAt: new Date(), updatedByUserId: actor.userId }).where(eq(schema.dashboards.id, id));
  forgetDashboardCache();
  await recordAudit({
    actorUserId: actor.userId,
    action: "dashboard.saved",
    targetType: "dashboard",
    targetId: id,
    metadata: { before: { name: before.name, madeFor: before.madeFor }, after: clean },
  });
}

// ------------------------------------------------------------- addresses

/** An address, only when it is one of this dashboard's. */
async function findAddress(dashboardId: string, addressId: string): Promise<{ address: AddressRow; all: AddressRow[] }> {
  const all = await platformDb().select().from(schema.dashboardAddresses).where(eq(schema.dashboardAddresses.dashboardId, dashboardId));
  const address = all.find((row) => row.id === addressId);
  if (!address) throw new DashboardError("That address is no longer on this dashboard.");
  return { address, all };
}

/** "Add an address". A dashboard's first address is its main one. Nothing is set up at Cloudflare until its records are asked for. */
export async function addAddress(actor: Viewer, dashboardId: string, typed: string): Promise<string> {
  superAdminOnly(actor);
  await findDashboard(dashboardId);
  let hostname: string;
  try {
    ({ hostname } = parseDashboardAddress(typed));
  } catch (error) {
    if (error instanceof DomainError) throw new DashboardError(error.message, "address");
    throw error;
  }
  try {
    await platformDb().transaction(async (tx) => {
      const existing = await tx.select({ id: schema.dashboardAddresses.id }).from(schema.dashboardAddresses).where(eq(schema.dashboardAddresses.dashboardId, dashboardId));
      await tx.insert(schema.dashboardAddresses).values({ dashboardId, hostname, isMain: existing.length === 0 });
      await recordAudit({ actorUserId: actor.userId, action: "dashboard.address_added", targetType: "dashboard", targetId: dashboardId, metadata: { hostname } }, tx);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new DashboardError("That address is already in use, by a dashboard or a chair's site.", "address");
    throw error;
  }
  return hostname;
}

async function applyState(row: AddressRow, state: ProviderHostname): Promise<void> {
  const now = new Date();
  await platformDb()
    .update(schema.dashboardAddresses)
    .set({
      cloudflareHostnameId: state.id,
      records: recordsFor(parseDashboardAddress(row.hostname).name, state, domainProvider().cnameTarget()),
      status: state.connected ? "active" : state.problem ? "failed" : "pending",
      activatedAt: state.connected ? (row.activatedAt ?? now) : null,
      lastCheckedAt: now,
    })
    .where(eq(schema.dashboardAddresses.id, row.id));
  forgetDashboardCache();
}

/**
 * "Show records" and "Check again". The first time, registers the address
 * with Cloudflare and gives the records to add; after that, asks for it to
 * be checked again now.
 */
export async function checkAddress(actor: Viewer, dashboardId: string, addressId: string): Promise<AddressView> {
  superAdminOnly(actor);
  const { address } = await findAddress(dashboardId, addressId);
  if (!domainsAvailable()) throw new DashboardError("Addresses cannot be connected yet: the platform's Cloudflare settings are missing.");
  const provider = domainProvider();
  try {
    const state = address.cloudflareHostnameId ? await provider.recheck(address.cloudflareHostnameId) : null;
    await applyState(address, state ?? (await provider.create(address.hostname)));
  } catch (error) {
    if (error instanceof DomainProviderError) throw new DashboardError(error.message);
    throw error;
  }
  const after = (await findAddress(dashboardId, addressId)).address;
  if (after.status === "active" && address.status !== "active") {
    await recordAudit({ actorUserId: actor.userId, action: "dashboard.address_connected", targetType: "dashboard", targetId: dashboardId, metadata: { hostname: address.hostname } });
  }
  return toAddressView(after);
}

/** Looks again at addresses that are still waiting, when the page is read. Quiet on failure: the page shows what was last known. */
export async function refreshAddresses(actor: Viewer, olderThanMs = 60_000): Promise<void> {
  superAdminOnly(actor);
  if (!domainsAvailable()) return;
  const rows = await platformDb().select().from(schema.dashboardAddresses);
  const provider = domainProvider();
  try {
    for (const row of rows) {
      const due = row.cloudflareHostnameId && row.status !== "active" && (!row.lastCheckedAt || Date.now() - row.lastCheckedAt.getTime() > olderThanMs);
      if (!due) continue;
      const state = await provider.get(row.cloudflareHostnameId!);
      if (state) await applyState(row, state);
    }
  } catch (error) {
    logWarning("Could not refresh a dashboard's address", error);
  }
}

/** "Make main": the address its pages are listed under. The others send visitors on to it. */
export async function makeMainAddress(actor: Viewer, dashboardId: string, addressId: string): Promise<string> {
  superAdminOnly(actor);
  const { address, all } = await findAddress(dashboardId, addressId);
  const main = all.find((row) => row.isMain);
  if (address.isMain) return address.hostname;
  const problem = mainAddressProblem(toAddressView(address), main && toAddressView(main));
  if (problem) throw new DashboardError(problem);
  await platformDb().transaction(async (tx) => {
    // One main address at a time: the old one lets go first.
    await tx.update(schema.dashboardAddresses).set({ isMain: false }).where(eq(schema.dashboardAddresses.dashboardId, dashboardId));
    await tx.update(schema.dashboardAddresses).set({ isMain: true }).where(eq(schema.dashboardAddresses.id, addressId));
    await recordAudit(
      { actorUserId: actor.userId, action: "dashboard.main_address_set", targetType: "dashboard", targetId: dashboardId, metadata: { before: main?.hostname ?? null, after: address.hostname } },
      tx,
    );
  });
  forgetDashboardCache();
  return address.hostname;
}

/** Takes an address away. The main one goes only when it is the last. */
export async function removeAddress(actor: Viewer, dashboardId: string, addressId: string): Promise<string> {
  superAdminOnly(actor);
  const { address, all } = await findAddress(dashboardId, addressId);
  if (address.isMain && all.length > 1) throw new DashboardError("Make another address the main one first.");
  await platformDb().transaction(async (tx) => {
    await tx.delete(schema.dashboardAddresses).where(eq(schema.dashboardAddresses.id, addressId));
    await recordAudit({ actorUserId: actor.userId, action: "dashboard.address_removed", targetType: "dashboard", targetId: dashboardId, metadata: { hostname: address.hostname } }, tx);
  });
  forgetDashboardCache();
  await removeFromProvider([address]);
  return address.hostname;
}
