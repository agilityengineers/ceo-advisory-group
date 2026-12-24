import "server-only";
import { and, eq } from "drizzle-orm";
import {
  applyLandingChange,
  BACKGROUNDS,
  keptSearch,
  landingChangeSchema,
  readLandingSettings,
  sameLanding,
  searchSchema,
  suiteRow,
  topSchema,
  withBackground,
  type Background,
  type LandingChange,
  type LandingSettings,
  type SearchWording,
  type SuiteRow,
  type TopWording,
} from "@/features/dashboard-landing/settings";
import { listAddOnRows } from "@/server/add-ons";
import { recordAudit } from "@/server/audit";
import { NotAllowedError } from "@/server/auth/guards";
import type { Viewer } from "@/server/auth/viewer";
import { forgetDashboardCache } from "@/server/dashboards";
import { platformDb, schema } from "@/server/db/client";
import { publicFilePath, saveUpload } from "@/server/files";
import { DashboardError } from "./store";

/**
 * A dashboard's landing page, for the super admin: the draft, Publish, and
 * the switch that shows the dashboard to visitors. It works the way a
 * chair's front page does: every change goes into the draft, and only
 * Publish changes what visitors read. Every function checks for the super
 * admin itself, whatever the page or action already checked.
 */

type Row = typeof schema.dashboards.$inferSelect;
type Tx = Parameters<Parameters<ReturnType<typeof platformDb>["transaction"]>[0]>[0];

export type LandingEdit = {
  draft: LandingSettings;
  /** Published at least once. */
  published: boolean;
  /** True when publishing would change what visitors read. */
  hasChanges: boolean;
  /** What "The suite" lists, by step. */
  suite: SuiteRow[];
};

function superAdminOnly(actor: Viewer) {
  if (!actor.isSuperAdmin) throw new NotAllowedError();
}

function usable(row: Row | undefined): Row {
  if (!row) throw new DashboardError("That dashboard no longer exists.");
  if (row.role === null) throw new DashboardError("This dashboard is held for later. It has no landing page yet.");
  return row;
}

/** The landing page as the screen edits it. Null for a dashboard held for later: nobody's wording is approved for it. */
export async function loadLanding(actor: Viewer, id: string): Promise<LandingEdit | null> {
  superAdminOnly(actor);
  const [row] = await platformDb().select().from(schema.dashboards).where(eq(schema.dashboards.id, id)).limit(1);
  if (!row || row.role === null) return null;
  const draft = readLandingSettings(row.landingDraft);
  const products = await listAddOnRows();
  return {
    draft,
    published: row.landingPublished !== null,
    hasChanges: row.landingPublished === null || !sameLanding(draft, readLandingSettings(row.landingPublished)),
    suite: draft.suite.map((step) => suiteRow(step.id, row.name, products)),
  };
}

/** Holds the dashboard's row while `work` runs, so two quick changes cannot overwrite each other. */
async function withDashboard<T>(id: string, work: (row: Row, tx: Tx) => Promise<T>): Promise<T> {
  return platformDb().transaction(async (tx) => {
    const [row] = await tx.select().from(schema.dashboards).where(eq(schema.dashboards.id, id)).limit(1).for("update");
    return work(usable(row), tx);
  });
}

async function changeDraft(actor: Viewer, id: string, change: (draft: LandingSettings, row: Row) => LandingSettings): Promise<void> {
  await withDashboard(id, async (row, tx) => {
    const next = readLandingSettings(change(readLandingSettings(row.landingDraft), row));
    await tx.update(schema.dashboards).set({ landingDraft: next, updatedAt: new Date(), updatedByUserId: actor.userId }).where(eq(schema.dashboards.id, id));
  });
}

/** One switch, arrow or "Use the original picture". */
export async function changeLanding(actor: Viewer, id: string, change: LandingChange): Promise<void> {
  superAdminOnly(actor);
  const clean = landingChangeSchema.parse(change);
  await changeDraft(actor, id, (draft) => applyLandingChange(draft, clean));
}

/** "Top of the page". A box left empty keeps the usual wording. */
export async function saveTop(actor: Viewer, id: string, top: TopWording): Promise<void> {
  superAdminOnly(actor);
  const clean = topSchema.parse(top);
  await changeDraft(actor, id, (draft) => ({ ...draft, top: clean }));
}

/** "Replace picture". The switch stays where it is. */
export async function replacePicture(actor: Viewer, id: string, background: Background, file: File): Promise<void> {
  superAdminOnly(actor);
  if (!BACKGROUNDS.includes(background)) throw new DashboardError("That picture could not be read.");
  // Nothing is kept for a dashboard that cannot have one.
  await withDashboard(id, async () => undefined);
  const saved = await saveUpload({ siteId: null, purpose: "dashboard_picture", file, uploadedByUserId: actor.userId });
  await changeDraft(actor, id, (draft) => withBackground(draft, background, { picture: publicFilePath(saved) }));
}

/** "Search engines": the title and the description. The usual words are not kept, so they follow the dashboard's name. */
export async function saveSearch(actor: Viewer, id: string, search: SearchWording): Promise<void> {
  superAdminOnly(actor);
  const clean = searchSchema.parse(search);
  await changeDraft(actor, id, (draft, row) => ({ ...draft, search: { ...draft.search, ...keptSearch(clean, row.name) } }));
}

/** "Picture for shared links". */
export async function uploadSharePicture(actor: Viewer, id: string, file: File): Promise<void> {
  superAdminOnly(actor);
  await withDashboard(id, async () => undefined);
  const saved = await saveUpload({ siteId: null, purpose: "dashboard_share_picture", file, uploadedByUserId: actor.userId });
  await changeDraft(actor, id, (draft) => ({ ...draft, search: { ...draft.search, picture: publicFilePath(saved) } }));
}

/**
 * "Let search engines list this page". Live, like the switch that shows
 * the dashboard: turning it off must not wait for a Publish.
 */
export async function switchListing(actor: Viewer, id: string, on: boolean): Promise<void> {
  superAdminOnly(actor);
  await withDashboard(id, async (row, tx) => {
    if (on) {
      if (row.landingPublished === null) throw new DashboardError("Publish the landing page first.");
      const [main] = await tx
        .select({ status: schema.dashboardAddresses.status })
        .from(schema.dashboardAddresses)
        .where(and(eq(schema.dashboardAddresses.dashboardId, id), eq(schema.dashboardAddresses.isMain, true)));
      if (main?.status !== "active") throw new DashboardError("Connect the main address first.");
    }
    if (row.searchListed === on) return;
    await tx.update(schema.dashboards).set({ searchListed: on, updatedAt: new Date(), updatedByUserId: actor.userId }).where(eq(schema.dashboards.id, id));
    await recordAudit({ actorUserId: actor.userId, action: "dashboard.listing_switched", targetType: "dashboard", targetId: id, metadata: { name: row.name, before: row.searchListed, after: on } }, tx);
  });
}

/** "Publish changes": the draft becomes what visitors read. */
export async function publishLanding(actor: Viewer, id: string): Promise<{ on: boolean }> {
  superAdminOnly(actor);
  return withDashboard(id, async (row, tx) => {
    const draft = readLandingSettings(row.landingDraft);
    const now = new Date();
    await tx
      .update(schema.dashboards)
      .set({ landingDraft: draft, landingPublished: draft, landingPublishedAt: now, updatedAt: now, updatedByUserId: actor.userId })
      .where(eq(schema.dashboards.id, id));
    await recordAudit({ actorUserId: actor.userId, action: "dashboard.page_published", targetType: "dashboard", targetId: id, metadata: { name: row.name } }, tx);
    return { on: row.enabled };
  });
}

/** "Show this dashboard to visitors". It needs a published page first; off, none of its addresses answers. */
export async function switchDashboard(actor: Viewer, id: string, on: boolean): Promise<void> {
  superAdminOnly(actor);
  await withDashboard(id, async (row, tx) => {
    if (on && row.landingPublished === null) throw new DashboardError("Publish the landing page first.");
    if (row.enabled === on) return;
    await tx.update(schema.dashboards).set({ enabled: on, updatedAt: new Date(), updatedByUserId: actor.userId }).where(eq(schema.dashboards.id, id));
    await recordAudit({ actorUserId: actor.userId, action: "dashboard.switched", targetType: "dashboard", targetId: id, metadata: { name: row.name, before: row.enabled, after: on } }, tx);
  });
  forgetDashboardCache();
}
