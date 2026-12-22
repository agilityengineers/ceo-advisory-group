import { DashboardsScreen } from "@/features/admin/dashboards/DashboardsScreen";
import { loadLanding } from "@/features/admin/dashboards/landing";
import { loadDashboards, refreshAddresses } from "@/features/admin/dashboards/store";
import { requireSuperAdmin } from "@/server/auth/guards";

export const metadata = { title: "Dashboards" };

/** Super admin, Dashboards, with the first one open, as drawn. Anyone else gets "not found". */
export default async function DashboardsPage() {
  const viewer = await requireSuperAdmin();
  await refreshAddresses(viewer);
  const dashboards = await loadDashboards(viewer);
  const open = dashboards[0] ?? null;
  return <DashboardsScreen dashboards={dashboards} open={open} landing={open && (await loadLanding(viewer, open.id))} />;
}
