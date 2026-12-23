import { notFound } from "next/navigation";
import { OpenDashboard } from "@/features/admin/dashboards/DashboardsScreen";
import { loadInvitationEdit } from "@/features/admin/dashboards/invitation";
import { InvitationFormTab } from "@/features/admin/dashboards/InvitationFormTab";
import { loadDashboards } from "@/features/admin/dashboards/store";
import { requireSuperAdmin } from "@/server/auth/guards";
import { PageHeader } from "@/ui/DashboardShell";

export const metadata = { title: "Dashboards, Invitation form" };

/** Super admin, Dashboards, the Invitation form tab. A dashboard held for later has none. */
export default async function InvitationFormPage({ params }: { params: Promise<{ key: string }> }) {
  const viewer = await requireSuperAdmin();
  const { key } = await params;
  const dashboard = (await loadDashboards(viewer)).find((one) => one.key === key);
  const form = dashboard && (await loadInvitationEdit(viewer, dashboard.id));
  if (!dashboard || !form) notFound();
  return (
    <>
      <PageHeader kicker="Super admin" title="Dashboards" />
      <OpenDashboard dashboard={dashboard} tab="form" />
      <InvitationFormTab key={dashboard.id} dashboard={dashboard} form={form} />
    </>
  );
}
