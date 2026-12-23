import { AddOnsScreen } from "@/features/add-ons/AddOnsScreen";
import { addOnsForSite } from "@/server/add-ons";
import { requireSiteAccess } from "@/server/auth/guards";
import { dashboardAddress } from "@/server/free-pages";

export const metadata = { title: "Add-ons" };

/** Dashboard, Add-ons: the add-ons the super admin promotes to this site. */
export default async function AddOnsPage(props: { params: Promise<{ site: string }> }) {
  const { site } = await props.params;
  const context = await requireSiteAccess(site, "addons.view");
  const [address, cards] = await Promise.all([dashboardAddress(context.site), addOnsForSite(context.site.id)]);
  return <AddOnsScreen site={context.site.slug} address={address} cards={cards} superAdmin={context.viewer.isSuperAdmin} freeAccount={context.site.accountLevel === "free"} />;
}
