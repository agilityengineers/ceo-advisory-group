import { notFound } from "next/navigation";
import { DashboardsScreen } from "@/features/admin/dashboards/DashboardsScreen";
import { loadLanding } from "@/features/admin/dashboards/landing";
import { loadDashboards, refreshAddresses } from "@/features/admin/dashboards/store";
import { requireSuperAdmin } from "@/server/auth/guards";

export const metadata = { title: "Dashboards" };

/** Super admin, Dashboards, with one of them open. */
export default async function OneDashboardPage({ params }: { params: Promise<{ key: string }> }) {
  const viewer = await requireSuperAdmin();
  const { key } = await params;
  await refreshAddresses(viewer);
  const dashboards = await loadDashboards(viewer);
  const open = dashboards.find((dashboard) => dashboard.key === key);
  if (!open) notFound();
  return <DashboardsScreen dashboards={dashboards} open={open} landing={await loadLanding(viewer, open.id)} />;
}
