import "server-only";
import { siteOrigin } from "@/features/front-page/metadata";
import type { FrontPageView } from "@/features/front-page/view";
import { appHosts } from "@/server/env";
import type { Host } from "./PublicParts";

/** The chairs a page names, as the front page shows them, each with where their name links (`chairLink`). */
export function hostsOf(view: FrontPageView): Host[] {
  return view.chairs.map((chair) => ({ name: chair.name, about: chair.about }));
}

/** "Trusted Advisor sign-in": on the app's own address, where sign-in lives, naming the site it came from. */
export function advisorSignInHref(siteSlug: string): string {
  return `${siteOrigin(appHosts()[0] ?? "")}/advisor/sign-in?site=${encodeURIComponent(siteSlug)}`;
}
