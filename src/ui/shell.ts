import "server-only";
import type { SiteContext } from "@/server/auth/guards";
import { ROLE_LABEL } from "@/server/auth/permissions";
import { normalizeDashboardPreferences, type DashboardPreferences } from "./dashboard-prefs";
import { buildNav, type NavGroup } from "./nav";

/**
 * The sidebar links, preferences, and role label for someone working on
 * one site. `gettingStarted` is true while their own guided set-up is
 * still open (`onboardingStanding`), which puts Get started in the menu.
 */
export function shellForSite(
  context: SiteContext,
  gettingStarted = false,
): { nav: NavGroup[]; roleLabel: string; prefs: DashboardPreferences } {
  const prefs = normalizeDashboardPreferences(context.site.dashboardPrefs);
  const nav = buildNav({
    gettingStarted,
    siteSlug: context.site.slug,
    can: context.can,
    // The platform's own site has no chair, so no Trusted Advisor group to ask about.
    managesAdvisors: context.holds("advisors.manage") && context.site.kind !== "main",
    trustedAdvisorsOn: context.features.isOn("trusted_advisors"),
    taVerified: context.features.taVerified,
    isSuperAdmin: context.viewer.isSuperAdmin,
    grouping: prefs.menuGrouping,
  });
  return {
    nav,
    roleLabel: context.viewer.isSuperAdmin ? "Super admin" : ROLE_LABEL[context.role],
    prefs,
  };
}

/** Where someone lands on a site: the first screen their role can use. */
export function firstScreen(context: SiteContext): string | null {
  const { nav } = shellForSite(context);
  const first = nav.find((group) => !group.admin)?.links[0];
  return first?.href ?? null;
}
