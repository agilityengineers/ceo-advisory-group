import "server-only";
import type { SiteContext } from "@/server/auth/guards";
import { ROLE_LABEL } from "@/server/auth/permissions";
import { buildNav, type NavGroup } from "./nav";

/** The sidebar links and role label for someone working on one site. */
export function shellForSite(context: SiteContext): { nav: NavGroup[]; roleLabel: string } {
  const nav = buildNav({
    siteSlug: context.site.slug,
    can: context.can,
    managesAdvisors: context.holds("advisors.manage"),
    trustedAdvisorsOn: context.features.isOn("trusted_advisors"),
    taVerified: context.features.taVerified,
    isSuperAdmin: context.viewer.isSuperAdmin,
  });
  return {
    nav,
    roleLabel: context.viewer.isSuperAdmin ? "Super admin" : ROLE_LABEL[context.role],
  };
}

/** Where someone lands on a site: the first screen their role can use. */
export function firstScreen(context: SiteContext): string | null {
  const { nav } = shellForSite(context);
  const first = nav.find((group) => !group.admin)?.links[0];
  return first?.href ?? null;
}
