import { requireSiteAccess, requireSuperAdmin } from "@/server/auth/guards";
import { PLATFORM } from "@/features/platform/identity";
import { DashboardShell } from "@/ui/DashboardShell";
import { buildNav } from "@/ui/nav";
import { shellForSite } from "@/ui/shell";

/**
 * Super admin screens. The sidebar shows the super admin's own site, as
 * drawn, with the "Super admin only" group beneath it.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireSuperAdmin();
  const own = viewer.memberships.find((m) => m.role !== "advisor");

  if (own) {
    const context = await requireSiteAccess(own.siteSlug);
    const { nav, prefs } = shellForSite(context);
    return (
      <DashboardShell viewer={viewer} roleLabel="Super admin" brandName={context.site.name} nav={nav} prefs={prefs}>
        {children}
      </DashboardShell>
    );
  }

  const nav = buildNav({
    siteSlug: null,
    can: () => false,
    managesAdvisors: false,
    trustedAdvisorsOn: false,
    taVerified: false,
    isSuperAdmin: true,
  });
  return (
    <DashboardShell viewer={viewer} roleLabel="Super admin" brandName={PLATFORM.name} nav={nav}>
      {children}
    </DashboardShell>
  );
}
