import "server-only";
import { asc, eq } from "drizzle-orm";
import { recordAudit } from "@/server/audit";
import { chairsWithPlaces, chosenChairs, type AreaChair } from "@/server/area-pages";
import { NotAllowedError } from "@/server/auth/guards";
import type { Viewer } from "@/server/auth/viewer";
import { platformDb, schema } from "@/server/db/client";
import { getSiteFeatures, setSiteFeature } from "@/server/features";
import { mainAddress } from "@/server/free-pages";
import { findMainSite } from "@/server/tenancy/sites";
import { areaPath, areaSchema, areaTitle, newAreaSchema, type AreaInput, type NewArea } from "./rules";

/**
 * The super admin's side of area pages. Every function checks for the
 * super admin itself, whatever the page or action already checked. A
 * chair is on a page only because the super admin put them there.
 */

export class AreaError extends Error {
  constructor(
    message: string,
    readonly errors: Record<string, string> = {},
  ) {
    super(message);
    this.name = "AreaError";
  }
}

type Admin = Pick<Viewer, "userId" | "isSuperAdmin">;
function assertSuperAdmin(viewer: Pick<Viewer, "isSuperAdmin">) {
  if (!viewer.isSuperAdmin) throw new NotAllowedError();
}

export type AreaView = { id: string; path: string; title: string; intro: string; published: boolean; memberIds: string[] };
export type AreasView = {
  /** The platform's own site's address, which every area page is under. Null until that site exists. */
  host: string | null;
  areas: AreaView[];
  /** Every chair who can be put on a page. */
  chairs: AreaChair[];
  /** Whether the general site's front page links to the published pages. */
  linksOn: boolean;
};

export async function loadAreas(viewer: Pick<Viewer, "isSuperAdmin">): Promise<AreasView> {
  assertSuperAdmin(viewer);
  const [pages, chairs, host, main] = await Promise.all([
    platformDb().select().from(schema.areaPages).orderBy(asc(schema.areaPages.path)),
    chairsWithPlaces(),
    mainAddress(),
    findMainSite(),
  ]);
  const chosen = await chosenChairs(pages.map((page) => page.id));
  return {
    host,
    areas: pages.map((page) => ({ id: page.id, path: page.path, title: page.title, intro: page.intro, published: page.published, memberIds: chosen.get(page.id) ?? [] })),
    chairs,
    linksOn: main ? (await getSiteFeatures(main.id)).isOn("area_links") : false,
  };
}

function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth += 1) {
    if ((current as { code?: string }).code === "23505") return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/** "Add an area": a new page, not published, with nobody on it. */
export async function createArea(viewer: Admin, input: NewArea): Promise<AreaView> {
  assertSuperAdmin(viewer);
  const parsed = newAreaSchema.safeParse(input);
  if (!parsed.success) throw new AreaError("Check the fields marked below.", Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message])));
  const path = areaPath(parsed.data);
  if (!path) throw new AreaError("Check the fields marked below.", { city: "Enter the city in letters." });
  try {
    const [page] = await platformDb().transaction(async (tx) => {
      const made = await tx.insert(schema.areaPages).values({ path, title: areaTitle(parsed.data), createdByUserId: viewer.userId }).returning();
      await recordAudit({ actorUserId: viewer.userId, action: "area.created", targetType: "area_page", targetId: made[0].id, metadata: { path } }, tx);
      return made;
    });
    return { id: page.id, path: page.path, title: page.title, intro: page.intro, published: page.published, memberIds: [] };
  } catch (error) {
    if (isUniqueViolation(error)) throw new AreaError("There is already a page for that area.", { city: "There is already a page for that area." });
    throw error;
  }
}

/** Saves a page's heading and opening, who is on it and in what order, and whether visitors see it. */
export async function saveArea(viewer: Admin, id: string, input: AreaInput): Promise<void> {
  assertSuperAdmin(viewer);
  const parsed = areaSchema.safeParse(input);
  if (!parsed.success) throw new AreaError("Check the fields marked below.", Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message])));
  const { title, intro, published } = parsed.data;
  const memberIds = [...new Set(parsed.data.memberIds)];
  // Only a chair who can be shown: one with a page of their own to lead to.
  const chairs = await chairsWithPlaces(memberIds);
  const unknown = memberIds.filter((memberId) => !chairs.some((chair) => chair.memberId === memberId));
  if (unknown.length > 0) throw new AreaError("One of those chairs no longer has a page of their own. Refresh the page and choose again.");
  if (published && memberIds.length === 0) throw new AreaError("Put at least one chair on the page before you publish it.");
  await platformDb().transaction(async (tx) => {
    const [page] = await tx.select().from(schema.areaPages).where(eq(schema.areaPages.id, id)).for("update");
    if (!page) throw new AreaError("That page no longer exists.");
    await tx.update(schema.areaPages).set({ title, intro, published, updatedAt: new Date() }).where(eq(schema.areaPages.id, id));
    await tx.delete(schema.areaPageChairs).where(eq(schema.areaPageChairs.areaPageId, id));
    if (memberIds.length > 0) {
      await tx.insert(schema.areaPageChairs).values(memberIds.map((memberId, sort) => ({ areaPageId: id, memberId, chairSiteId: chairs.find((chair) => chair.memberId === memberId)!.siteId, sort })));
    }
    await recordAudit({ actorUserId: viewer.userId, action: "area.saved", targetType: "area_page", targetId: id, metadata: { path: page.path, published, chairs: memberIds.length } }, tx);
  });
}

export async function removeArea(viewer: Admin, id: string): Promise<void> {
  assertSuperAdmin(viewer);
  await platformDb().transaction(async (tx) => {
    const [page] = await tx.delete(schema.areaPages).where(eq(schema.areaPages.id, id)).returning();
    if (page) await recordAudit({ actorUserId: viewer.userId, action: "area.removed", targetType: "area_page", targetId: id, metadata: { path: page.path } }, tx);
  });
}

/** Whether the general site's front page links to the published area pages. */
export async function setAreaLinks(viewer: Admin, on: boolean): Promise<void> {
  assertSuperAdmin(viewer);
  const main = await findMainSite();
  if (!main) throw new AreaError("The main site has not been set up yet.");
  await setSiteFeature({ siteId: main.id, featureKey: "area_links", enabled: on, actorUserId: viewer.userId });
}
