import "server-only";
import type { SiteContext } from "@/server/auth/guards";
import { isChairRole } from "@/server/auth/permissions";
import { firstScreen } from "@/ui/shell";
import { profileHasName } from "./queries";

/**
 * Where someone lands on their site after signing in.
 *
 * A chair or co-chair starts on Profile & integrations until their own
 * profile has a first and last name, and on Front page from then on.
 * An assistant lands on the first screen they may use.
 */
export async function landingPath(context: SiteContext): Promise<string | null> {
  const membership = context.viewer.memberships.find((m) => m.siteId === context.site.id);
  if (membership && isChairRole(membership.role)) {
    const named = await profileHasName(context.site.id, membership.memberId);
    return `/dashboard/${context.site.slug}/${named ? "front-page" : "profile"}`;
  }
  return firstScreen(context);
}
