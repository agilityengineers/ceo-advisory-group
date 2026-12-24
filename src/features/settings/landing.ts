import "server-only";
import type { SiteContext } from "@/server/auth/guards";
import { isChairRole, type Capability } from "@/server/auth/permissions";
import { normalizeDashboardPreferences, type StartPage } from "@/ui/dashboard-prefs";
import { onboardingStanding } from "@/features/onboarding/store";
import { firstScreen } from "@/ui/shell";
import { profileHasName } from "./queries";

const START_PAGE_CAPABILITY: Record<StartPage, Capability> = {
  "front-page": "front_page.edit",
  leads: "leads.work",
  meetings: "meetings.edit",
  events: "events.edit",
  profile: "site.settings",
};

/**
 * Where someone lands on their site after signing in.
 *
 * A chair or co-chair whose invitation started the guided set-up lands
 * on Get started until they finish it or put it aside. Otherwise they
 * start on Profile & integrations until their own profile has a first
 * and last name, and on the site's chosen start page (Front page by
 * default) from then on. An assistant lands on the first screen they may
 * use.
 */
export async function landingPath(context: SiteContext): Promise<string | null> {
  const membership = context.viewer.memberships.find((m) => m.siteId === context.site.id);
  if (membership && isChairRole(membership.role)) {
    if ((await onboardingStanding(context)).sendThere) return `/dashboard/${context.site.slug}/get-started`;
    const named = await profileHasName(context.site.id, membership.memberId);
    if (!named) return `/dashboard/${context.site.slug}/profile`;
    const { startPage } = normalizeDashboardPreferences(context.site.dashboardPrefs);
    if (context.can(START_PAGE_CAPABILITY[startPage])) return `/dashboard/${context.site.slug}/${startPage}`;
    // A free account has no front page: its chair starts on their own page.
    if (context.can("front_page.edit")) return `/dashboard/${context.site.slug}/front-page`;
    return context.can("chair_page.edit") ? `/dashboard/${context.site.slug}/chair-page` : firstScreen(context);
  }
  return firstScreen(context);
}
