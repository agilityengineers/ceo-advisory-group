import { AreasScreen } from "@/features/admin/areas/AreasScreen";
import { loadAreas } from "@/features/admin/areas/store";
import { originMaker } from "@/features/front-page/metadata";
import { requireSuperAdmin } from "@/server/auth/guards";
import { PageHeader } from "@/ui/DashboardShell";

export const metadata = { title: "Areas" };

/**
 * Super admin: Areas. Pages on the main site that list the chairs in one
 * place. There is no drawing for this screen: it is built from the parts
 * All chair sites is drawn with.
 */
export default async function AreasPage() {
  const viewer = await requireSuperAdmin();
  const view = await loadAreas(viewer);
  const origin = view.host ? (await originMaker())(view.host) : null;
  return (
    <>
      <PageHeader kicker="Super admin" title="Areas" />
      <AreasScreen view={view} origin={origin} />
    </>
  );
}
