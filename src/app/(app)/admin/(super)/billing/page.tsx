import { BillingScreen } from "@/features/admin/billing/BillingScreen";
import { loadBilling } from "@/features/admin/billing/store";
import { requireSuperAdmin } from "@/server/auth/guards";
import { PageHeader } from "@/ui/DashboardShell";

export const metadata = { title: "Plans & billing" };

/**
 * Super admin: Plans & billing. The plans chairs can enrol in, what each
 * includes, what an add-on costs by itself, and each chair's account.
 * There is no drawing for this screen: it is built from the parts All
 * chair sites is drawn with.
 */
export default async function BillingPage() {
  const viewer = await requireSuperAdmin();
  const view = await loadBilling(viewer);
  return (
    <>
      <PageHeader kicker="Super admin" title="Plans & billing" />
      <BillingScreen view={view} />
    </>
  );
}
