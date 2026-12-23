import { notFound } from "next/navigation";
import { OpenDashboard } from "@/features/admin/dashboards/DashboardsScreen";
import { loadRequests } from "@/features/admin/dashboards/requests";
import { RequestsTab } from "@/features/admin/dashboards/RequestsTab";
import { loadDashboards } from "@/features/admin/dashboards/store";
import { requireSuperAdmin } from "@/server/auth/guards";
import { PageHeader } from "@/ui/DashboardShell";

export const metadata = { title: "Dashboards, Requests" };

/** Super admin, Dashboards, the Requests tab. A dashboard held for later has none. */
export default async function RequestsPage({ params }: { params: Promise<{ key: string }> }) {
  const viewer = await requireSuperAdmin();
  const { key } = await params;
  const dashboard = (await loadDashboards(viewer)).find((one) => one.key === key);
  const edit = dashboard && (await loadRequests(viewer, dashboard.id));
  if (!dashboard || !edit) notFound();
  return (
    <>
      <PageHeader kicker="Super admin" title="Dashboards" />
      <OpenDashboard dashboard={dashboard} tab="requests" />
      <RequestsTab key={dashboard.id} dashboard={dashboard} edit={edit} />
    </>
  );
}
