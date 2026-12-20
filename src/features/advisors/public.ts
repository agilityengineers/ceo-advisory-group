import "server-only";
import { siteOrigin } from "@/features/front-page/metadata";
import type { FrontPageView } from "@/features/front-page/view";
import { groupChairsOf, type PublicGroup } from "@/features/groups/public";
import { appHosts } from "@/server/env";
import type { Host } from "./PublicParts";

/**
 * The chairs a page names: the ones who lead the page's Trusted Advisor
 * group, each with where their name links (`chairLink`). The front page's
 * Single chair / Co-chairs setting plays no part.
 */
export function hostsOf(view: FrontPageView, group: Pick<PublicGroup, "chairMemberIds"> | null): Host[] {
  return groupChairsOf(view.everyChair, group).map((chair) => ({ name: chair.name, about: chair.about }));
}

/** "Trusted Advisor sign-in": on the app's own address, where sign-in lives, naming the site it came from. */
export function advisorSignInHref(siteSlug: string): string {
  return `${siteOrigin(appHosts()[0] ?? "")}/advisor/sign-in?site=${encodeURIComponent(siteSlug)}`;
}
