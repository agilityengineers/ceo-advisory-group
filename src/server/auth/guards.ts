import "server-only";
import { notFound, redirect } from "next/navigation";
import type { SiteRole } from "@/server/db/schema";
import { getSiteFeatures, type SiteFeatures } from "@/server/features";
import { findSiteBySlug, type SiteRecord } from "@/server/tenancy/sites";
import { CAPABILITY_FEATURE, roleCan, type Capability } from "./permissions";
import { getViewer, type Viewer } from "./viewer";

/**
 * The checks every page and every action starts with. Hiding a link is
 * not access control: these run on the server each time, whatever the
 * browser was shown.
 */

export class NotAllowedError extends Error {
  constructor(message = "You do not have access to do that.") {
    super(message);
    this.name = "NotAllowedError";
  }
}

export type SiteContext = {
  viewer: Viewer;
  site: SiteRecord;
  /** The viewer's role on this site. The super admin acts as a chair everywhere. */
  role: SiteRole;
  actingAsSuperAdmin: boolean;
  features: SiteFeatures;
  can(capability: Capability): boolean;
};

/** For pages: sends a signed-out visitor to sign in. */
export async function requireViewer(): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) redirect("/sign-in");
  return viewer;
}

/** For super admin pages: anyone else gets "not found", not a hint the page exists. */
export async function requireSuperAdmin(): Promise<Viewer> {
  const viewer = await requireViewer();
  if (!viewer.isSuperAdmin) notFound();
  return viewer;
}

/** For super admin actions: throws instead of redirecting. */
export async function assertSuperAdmin(): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer || !viewer.isSuperAdmin) throw new NotAllowedError();
  return viewer;
}

async function buildSiteContext(viewer: Viewer, siteSlug: string): Promise<SiteContext | null> {
  const site = await findSiteBySlug(siteSlug);
  if (!site) return null;
  const membership = viewer.memberships.find((m) => m.siteId === site.id);
  if (!membership && !viewer.isSuperAdmin) return null;
  if (site.status !== "active" && !viewer.isSuperAdmin) return null;

  const role: SiteRole = membership?.role ?? "chair";
  const features = await getSiteFeatures(site.id);
  const can = (capability: Capability) => {
    if (!roleCan(role, capability)) return false;
    const feature = CAPABILITY_FEATURE[capability];
    return feature ? features.isOn(feature) : true;
  };
  return { viewer, site, role, actingAsSuperAdmin: !membership, features, can };
}

/**
 * For site pages. The viewer must belong to the site (or be the super
 * admin), hold the capability, and the feature behind it must be on.
 * Anything else is "not found".
 */
export async function requireSiteAccess(siteSlug: string, capability?: Capability): Promise<SiteContext> {
  const viewer = await requireViewer();
  const context = await buildSiteContext(viewer, siteSlug);
  if (!context) notFound();
  if (capability && !context.can(capability)) notFound();
  return context;
}

/** For site actions: the same checks, throwing instead of redirecting. */
export async function assertSiteAccess(siteSlug: string, capability: Capability): Promise<SiteContext> {
  const viewer = await getViewer();
  if (!viewer) throw new NotAllowedError("Sign in to continue.");
  const context = await buildSiteContext(viewer, siteSlug);
  if (!context || !context.can(capability)) throw new NotAllowedError();
  return context;
}
