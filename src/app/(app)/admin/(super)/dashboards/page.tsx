import { DashboardsScreen } from "@/features/admin/dashboards/DashboardsScreen";
import { loadDashboards, refreshAddresses } from "@/features/admin/dashboards/store";
import { requireSuperAdmin } from "@/server/auth/guards";

export const metadata = { title: "Dashboards" };

/** Super admin, Dashboards, with the first one open, as drawn. Anyone else gets "not found". */
export default async function DashboardsPage() {
  const viewer = await requireSuperAdmin();
  await refreshAddresses(viewer);
  const dashboards = await loadDashboards(viewer);
  return <DashboardsScreen dashboards={dashboards} open={dashboards[0] ?? null} />;
}
