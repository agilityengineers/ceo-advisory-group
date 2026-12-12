import "server-only";
import { eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { schema, siteDb } from "@/server/db/client";
import { getSiteFeatures, type SiteFeatures } from "@/server/features";
import { findSiteBySlug, type SiteRecord } from "@/server/tenancy/sites";
import { NotAllowedError } from "./guards";
import { CAPABILITY_FEATURE, roleCan } from "./permissions";
import { getViewer, type Viewer } from "./viewer";

/**
 * Who may work on a Trusted Advisor's own profile: the advisor, signed in
 * with the membership their invitation became, while the site's Trusted
 * Advisors page is switched on. Nobody else, not even the site's chair,
 * comes through here: the chair edits an advisor from their own dashboard.
 *
 * The advisor is not one of the site's team (see makeSiteContext), so
 * every dashboard address of the site stays "not found" to them, and
 * their database door (`advisorDb`) only opens onto their own row.
 */

export type AdvisorAccess = {
  viewer: Viewer;
  site: SiteRecord;
  features: SiteFeatures;
  memberId: string;
  advisorId: string;
};

const SLUG = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/** The rules on their own, for the tests. */
export async function resolveAdvisorAccess(viewer: Viewer, siteSlug: string): Promise<AdvisorAccess | null> {
  if (!SLUG.test(siteSlug)) return null;
  const membership = viewer.memberships.find((m) => m.siteSlug === siteSlug && m.role === "advisor");
  if (!membership || !roleCan("advisor", "advisor.self")) return null;
  const site = await findSiteBySlug(siteSlug);
  if (!site || site.status !== "active" || site.id !== membership.siteId) return null;
  const features = await getSiteFeatures(site.id);
  if (!features.isOn(CAPABILITY_FEATURE["advisor.self"] ?? "trusted_advisors")) return null;
  // A removed advisor has no row: their page is gone and so is their way in.
  const rows = await siteDb(site.id, (tx) =>
    tx.select({ id: schema.advisors.id }).from(schema.advisors).where(eq(schema.advisors.memberId, membership.memberId)).limit(1),
  );
  const advisorId = rows[0]?.id;
  return advisorId ? { viewer, site, features, memberId: membership.memberId, advisorId } : null;
}

/** For the advisor's pages: a stranger gets "not found", and nobody signed in goes to the advisor sign-in. */
export async function requireAdvisorAccess(siteSlug: string): Promise<AdvisorAccess> {
  const viewer = await getViewer();
  if (!viewer) redirect("/advisor/sign-in");
  const access = await resolveAdvisorAccess(viewer, siteSlug);
  if (!access) notFound();
  return access;
}

/** For the advisor's actions: the same checks, throwing instead. */
export async function assertAdvisorAccess(siteSlug: string): Promise<AdvisorAccess> {
  const viewer = await getViewer();
  if (!viewer) throw new NotAllowedError("Sign in to continue.");
  const access = await resolveAdvisorAccess(viewer, siteSlug);
  if (!access) throw new NotAllowedError();
  return access;
}

/** The groups a person advises in that are open to them now, for /advisor. */
export async function advisorGroups(viewer: Viewer): Promise<AdvisorAccess[]> {
  const found = await Promise.all(
    viewer.memberships.filter((m) => m.role === "advisor").map((membership) => resolveAdvisorAccess(viewer, membership.siteSlug)),
  );
  return found.filter((access): access is AdvisorAccess => access !== null);
}
