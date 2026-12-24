import { redirect } from "next/navigation";
import { AddOnsScreen } from "@/features/add-ons/AddOnsScreen";
import { addOnsForSite } from "@/server/add-ons";
import { requireSiteAccess } from "@/server/auth/guards";
import { finishCheckout, loadAccount } from "@/server/billing";
import { dashboardAddress } from "@/server/free-pages";

export const metadata = { title: "Add-ons" };

/** Dashboard, Add-ons: the site's account, and the add-ons the super admin promotes to it. */
export default async function AddOnsPage(props: { params: Promise<{ site: string }>; searchParams: Promise<{ paid?: string | string[]; thanks?: string | string[] }> }) {
  const { site } = await props.params;
  const context = await requireSiteAccess(site, "addons.view");
  const asked = await props.searchParams;
  // Back from Stripe's page: ask Stripe what came of it, so the account is right at once. Then the
  // whole screen is read again, menu included, because the account's level may have just changed.
  if (typeof asked.paid === "string") redirect(`/dashboard/${context.site.slug}/add-ons?thanks=${await finishCheckout(context, asked.paid)}`);
  const [address, account] = await Promise.all([dashboardAddress(context.site), loadAccount(context)]);
  // An add-on the site has is listed for it, even one that is hidden from other chairs.
  const has = Object.entries(account.addOns).flatMap(([id, offer]) => (offer.label ? id : []));
  const cards = await addOnsForSite(context.site.id, has);
  const said =
    asked.thanks === "paid"
      ? { ok: true, text: "Thank you. Your payment went through, and your account is up to date." }
      : asked.thanks === "waiting"
        ? { ok: true, text: "Thank you. Stripe is finishing your payment. Your account updates by itself in a minute or two." }
        : null;
  return <AddOnsScreen site={context.site.slug} address={address} cards={cards} superAdmin={context.viewer.isSuperAdmin} account={account} said={said} />;
}
