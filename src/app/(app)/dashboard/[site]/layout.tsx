import { DEFAULT_LOGO } from "@/features/front-page/settings";
import { loadFrontPage } from "@/features/front-page/store";
import { onboardingStanding } from "@/features/onboarding/store";
import { requireSiteAccess } from "@/server/auth/guards";
import { isMainSite } from "@/server/tenancy/sites";
import { DashboardShell } from "@/ui/DashboardShell";
import { shellForSite } from "@/ui/shell";

/** Everything under /dashboard/<site> sits inside that site's sidebar. */
export default async function SiteDashboardLayout(props: {
  children: React.ReactNode;
  params: Promise<{ site: string }>;
}) {
  const { site } = await props.params;
  const context = await requireSiteAccess(site);
  const { nav, roleLabel, prefs } = shellForSite(context, (await onboardingStanding(context)).open);
  // The sidebar wears the logo the chair is working on, as the Front page screen draws it.
  const { logo } = (await loadFrontPage(context.site.id)).draft;
  return (
    <DashboardShell
      viewer={context.viewer}
      roleLabel={roleLabel}
      // The platform's own site can share a chair site's name, so the sidebar says which one this is.
      brandName={isMainSite(context.site) ? `${context.site.name} main site` : context.site.name}
      logo={{ src: logo.src, show: logo.show, whiteBackground: logo.background === "white", isDefault: logo.src === DEFAULT_LOGO }}
      nav={nav}
      prefs={prefs}
    >
      {props.children}
    </DashboardShell>
  );
}
