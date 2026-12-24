import "server-only";
import { notFound, redirect } from "next/navigation";
import { levelAllowsCapability } from "@/features/access/levels";
import type { SiteRole } from "@/server/db/schema";
import { getSiteFeatures, type SiteFeatures } from "@/server/features";
import { findSiteBySlug, type SiteRecord } from "@/server/tenancy/sites";
import { CAPABILITY_FEATURE, capabilitiesFor, isChairRole, type Capability } from "./permissions";
import { getSignedInViewer, getViewer, type Viewer } from "./viewer";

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
  /** The viewer's own membership row, or null for the super admin visiting. */
  memberId: string | null;
  /**
   * A chair, a co-chair, or the super admin: someone who leads the site.
   * Use it for what belongs to a chair as a person (Get started, being
   * named on pages). For keys and other people's access use actsAsChair.
   */
  isChair: boolean;
  /** An assistant the super admin gave Full access. Still an assistant: never in a group or on a page. */
  fullAccess: boolean;
  /**
   * A chair, a co-chair, the super admin, or an assistant with Full access.
   * Only they may connect keys or change what an assistant can use.
   */
  actsAsChair: boolean;
  features: SiteFeatures;
  /** Holds the capability and the feature behind it is on. */
  can(capability: Capability): boolean;
  /** Holds the capability, whether or not its feature is on. */
  holds(capability: Capability): boolean;
};

/** For pages: sends a signed-out visitor to sign in (a Trusted Advisor to their own sign-in). */
export async function requireViewer(signIn: "/sign-in" | "/advisor/sign-in" = "/sign-in"): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) redirect(signIn);
  return viewer;
}

/**
 * For actions anyone signed in takes for themselves, such as accepting an
 * invitation sent to their own email. The action checks the rest.
 */
export async function assertSignedIn(): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) throw new NotAllowedError("Sign in to continue.");
  // An answer in a person's own name is theirs to give, not the super admin's while viewing as them.
  if (viewer.impersonatedBy) throw new NotAllowedError(`Only ${viewer.name} can answer this. You are viewing as them.`);
  return viewer;
}

/** For super admin pages: anyone else gets "not found", not a hint the page exists. */
export async function requireSuperAdmin(): Promise<Viewer> {
  const viewer = await requireViewer();
  if (!viewer.isSuperAdmin) notFound();
  return viewer;
}

/**
 * For super admin actions: throws instead of redirecting. While the super
 * admin is viewing as someone this refuses, as it would refuse that person.
 */
export async function assertSuperAdmin(): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer || !viewer.isSuperAdmin) throw new NotAllowedError();
  return viewer;
}

/**
 * For ending "View as", and nothing else: the super admin who is really
 * signed in, whoever they are viewing as. Every other check asks about
 * the person being viewed as.
 */
export async function assertSuperAdminSelf(): Promise<Viewer> {
  const viewer = await getSignedInViewer();
  if (!viewer || !viewer.isSuperAdmin) throw new NotAllowedError();
  return viewer;
}

/**
 * What one person may do on one site, or null when they have no business
 * there. Kept apart from the database so the rules can be tested directly.
 */
export function makeSiteContext(viewer: Viewer, site: SiteRecord, features: SiteFeatures): SiteContext | null {
  // A Trusted Advisor is not one of the site's team: their own door is
  // advisor-access.ts, and no dashboard address of the site opens to them.
  const membership = viewer.memberships.find((m) => m.siteId === site.id && m.role !== "advisor");
  if (!membership && !viewer.isSuperAdmin) return null;
  if (site.status !== "active" && !viewer.isSuperAdmin) return null;

  // The super admin acts as a chair on every site, their own included.
  const role: SiteRole = viewer.isSuperAdmin ? "chair" : (membership?.role ?? "chair");
  // An assistant's screens are the ones their chair chose for them.
  const fullAccess = !viewer.isSuperAdmin && role === "assistant" && membership?.fullAccess === true;
  // The account's level decides which screens exist at all, for everyone on the site.
  const held = capabilitiesFor(role, membership?.capabilities, fullAccess).filter((capability) => levelAllowsCapability(site.accountLevel, capability));
  const holds = (capability: Capability) => held.includes(capability);
  const can = (capability: Capability) => {
    if (!holds(capability)) return false;
    const feature = CAPABILITY_FEATURE[capability];
    return feature ? features.isOn(feature) : true;
  };
  return {
    viewer,
    site,
    role,
    actingAsSuperAdmin: !membership,
    memberId: membership?.memberId ?? null,
    isChair: isChairRole(role),
    fullAccess,
    actsAsChair: isChairRole(role) || fullAccess,
    features,
    can,
    holds,
  };
}

async function buildSiteContext(viewer: Viewer, siteSlug: string): Promise<SiteContext | null> {
  const site = await findSiteBySlug(siteSlug);
  if (!site) return null;
  // Checked before the features are read, so a stranger costs one query.
  if (!viewer.isSuperAdmin && !viewer.memberships.some((m) => m.siteId === site.id && m.role !== "advisor")) return null;
  return makeSiteContext(viewer, site, await getSiteFeatures(site.id));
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

/**
 * For the few actions that work before a feature is on, such as asking
 * for the Trusted Advisors page: the viewer must belong to the site, and
 * the action checks what they hold itself.
 */
export async function assertSiteContext(siteSlug: string): Promise<SiteContext> {
  const viewer = await getViewer();
  if (!viewer) throw new NotAllowedError("Sign in to continue.");
  const context = await buildSiteContext(viewer, siteSlug);
  if (!context) throw new NotAllowedError();
  return context;
}
