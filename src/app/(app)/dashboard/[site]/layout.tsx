import { requireSiteAccess } from "@/server/auth/guards";
import { DashboardShell } from "@/ui/DashboardShell";
import { shellForSite } from "@/ui/shell";

/** Everything under /dashboard/<site> sits inside that site's sidebar. */
export default async function SiteDashboardLayout(props: {
  children: React.ReactNode;
  params: Promise<{ site: string }>;
}) {
  const { site } = await props.params;
  const context = await requireSiteAccess(site);
  const { nav, roleLabel } = shellForSite(context);
  return (
    <DashboardShell viewer={context.viewer} roleLabel={roleLabel} brandName={context.site.name} nav={nav}>
      {props.children}
    </DashboardShell>
  );
}
