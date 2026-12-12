import { OutreachScreen } from "@/features/admin/outreach/OutreachScreen";
import { loadOutreachScreen } from "@/features/admin/outreach/view";
import { requireSuperAdmin } from "@/server/auth/guards";

export const metadata = { title: "Chair outreach" };

/** Super admin, Chair outreach. Anyone else gets "not found". */
export default async function ChairOutreachPage() {
  const viewer = await requireSuperAdmin();
  const data = await loadOutreachScreen(viewer);
  return <OutreachScreen {...data} />;
}
