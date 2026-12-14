import { redirect } from "next/navigation";
import { requireSuperAdmin } from "@/server/auth/guards";
import { findMainSite } from "@/server/tenancy/sites";
import { PageHeader } from "@/ui/DashboardShell";

export const metadata = { title: "Main site" };

/**
 * The super admin's way to the platform's own site: sends them to its
 * Guests & leads board, where each person who asked on the main site
 * waits for a chair. Its Front page is in the sidebar from there.
 */
export default async function MainSiteEntryPage() {
  await requireSuperAdmin();
  const main = await findMainSite();
  if (main) redirect(`/dashboard/${main.slug}/leads`);
  return (
    <>
      <PageHeader kicker="Super admin" title="Main site" />
      <p className="page-lead">The main site has not been set up yet. It is made the next time the app is published.</p>
    </>
  );
}
