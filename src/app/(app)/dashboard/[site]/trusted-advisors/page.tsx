import { notFound } from "next/navigation";
import { AdvisorsScreen } from "@/features/advisors/AdvisorsScreen";
import { loadSetup } from "@/features/advisors/store";
import { publicOrigin } from "@/features/front-page/metadata";
import { formatLongDate } from "@/features/time/zones";
import { requireSiteAccess } from "@/server/auth/guards";
import { primaryAddress } from "@/server/tenancy/sites";

export const metadata = { title: "Trusted Advisors" };

/**
 * Dashboard, Trusted Advisors. Design file: AdvisorsSetup.dc.html.
 *
 * Open before the feature is on, because this is where a chair asks for
 * it. Once the group is verified, the page is "not found" while the super
 * admin has it switched off.
 */
export default async function TrustedAdvisorsPage(props: { params: Promise<{ site: string }> }) {
  const { site: slug } = await props.params;
  const context = await requireSiteAccess(slug);
  if (!context.holds("advisors.manage")) notFound();
  if (context.features.taVerified && !context.can("advisors.manage")) notFound();
  const { site } = context;
  const [setup, address, origin] = await Promise.all([loadSetup(site.id), primaryAddress(site), publicOrigin(site)]);
  const { verifiedAt, requestedAt } = setup.verification;
  return (
    <AdvisorsScreen
      slug={site.slug}
      address={address}
      origin={origin}
      setup={setup}
      verifiedOn={verifiedAt ? formatLongDate(verifiedAt, site.timeZone) : ""}
      requestedOn={requestedAt ? formatLongDate(requestedAt, site.timeZone) : ""}
    />
  );
}
