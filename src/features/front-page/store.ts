import "server-only";
import { eq } from "drizzle-orm";
import { recordAudit } from "@/server/audit";
import { schema, siteDb, type SiteTx } from "@/server/db/client";
import { defaultSettings, readSettings, sameSettings, type FrontPageSettings } from "./settings";

/**
 * A site's front page settings: the draft and the published copy.
 *
 * Every change on the settings screen goes into the draft. Visitors only
 * ever read the published copy, and "Publish changes" replaces it with
 * the draft in one step.
 */

export type FrontPage = {
  draft: FrontPageSettings;
  published: FrontPageSettings;
  publishedAt: Date | null;
  /** True when publishing would change what visitors see. */
  hasChanges: boolean;
};

type Row = typeof schema.siteFrontPages.$inferSelect;

/**
 * Gives a site its starting front page if it has none yet. Never
 * overwrites one. Without settings, a site gets the usual start, keeping
 * the chairs setting it already had.
 */
export async function ensureFrontPage(tx: SiteTx, siteId: string, settings?: FrontPageSettings) {
  let start = settings;
  if (!start) {
    const site = await tx.select({ chairsMode: schema.sites.chairsMode }).from(schema.sites).where(eq(schema.sites.id, siteId)).limit(1);
    start = { ...defaultSettings(), chairsMode: site[0]?.chairsMode ?? "single" };
  }
  await tx
    .insert(schema.siteFrontPages)
    .values({ siteId, draft: start, published: start, publishedAt: new Date() })
    .onConflictDoNothing();
}

/** The site's row, made on the spot for a site that has none. `lock` holds it until the work is done. */
async function rowFor(tx: SiteTx, siteId: string, lock: boolean): Promise<Row> {
  const read = async () => {
    const query = tx.select().from(schema.siteFrontPages).where(eq(schema.siteFrontPages.siteId, siteId)).limit(1);
    return (lock ? await query.for("update") : await query)[0];
  };
  const found = await read();
  if (found) return found;
  await ensureFrontPage(tx, siteId);
  const made = await read();
  if (!made) throw new Error("The front page could not be started.");
  return made;
}

function toFrontPage(row: Row): FrontPage {
  const draft = readSettings(row.draft);
  const published = readSettings(row.published);
  return { draft, published, publishedAt: row.publishedAt, hasChanges: !sameSettings(draft, published) };
}

export async function loadFrontPage(siteId: string): Promise<FrontPage> {
  return siteDb(siteId, async (tx) => toFrontPage(await rowFor(tx, siteId, false)));
}

/**
 * Changes the draft. `change` gets the current draft and returns the new
 * one; the row is locked while it runs, so two quick changes cannot
 * overwrite each other. The result is checked against the settings' own
 * rules before it is stored.
 */
export async function changeDraft(
  siteId: string,
  change: (draft: FrontPageSettings, tx: SiteTx) => Promise<FrontPageSettings> | FrontPageSettings,
): Promise<FrontPage> {
  return siteDb(siteId, async (tx) => {
    const row = await rowFor(tx, siteId, true);
    const next = readSettings(await change(readSettings(row.draft), tx));
    const updated = await tx
      .update(schema.siteFrontPages)
      .set({ draft: next, updatedAt: new Date() })
      .where(eq(schema.siteFrontPages.siteId, siteId))
      .returning();
    return toFrontPage(updated[0]);
  });
}

/** Makes the draft what visitors see. */
export async function publishFrontPage(siteId: string, actorUserId: string): Promise<FrontPage> {
  return siteDb(siteId, async (tx) => {
    const row = await rowFor(tx, siteId, true);
    const draft = readSettings(row.draft);
    const now = new Date();
    const updated = await tx
      .update(schema.siteFrontPages)
      .set({ published: draft, publishedAt: now, publishedByUserId: actorUserId, updatedAt: now })
      .where(eq(schema.siteFrontPages.siteId, siteId))
      .returning();
    // Other screens (Team & access, meeting pages) read the chairs setting from the site itself.
    await tx.update(schema.sites).set({ chairsMode: draft.chairsMode, updatedAt: now }).where(eq(schema.sites.id, siteId));
    await recordAudit(
      {
        siteId,
        actorUserId,
        action: "front_page.published",
        targetType: "site",
        targetId: siteId,
        metadata: { template: draft.template, chairsMode: draft.chairsMode },
      },
      tx,
    );
    return toFrontPage(updated[0]);
  });
}
