import { notFound } from "next/navigation";
import { AdvisorForm } from "@/features/advisors/AdvisorForm";
import { ReviewDecision, ReviewPanel, YourPageCard } from "@/features/advisors/parts";
import { visitorRows } from "@/features/advisors/self";
import { loadAdvisorForChair, loadSetup } from "@/features/advisors/store";
import { publicOrigin } from "@/features/front-page/metadata";
import { formatLongDate } from "@/features/time/zones";
import { requireSiteAccess } from "@/server/auth/guards";
import { loadIndustries } from "@/server/industries";
import { primaryAddress } from "@/server/tenancy/sites";

export const metadata = { title: "Trusted Advisors" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Dashboard, Trusted Advisors, one advisor open for editing. Not drawn:
 * it opens the same fields the advisor sees on their own dashboard
 * (AdvisorDashboard.dc.html), in the same style, with the chair's
 * approve or discard for changes the advisor sent.
 */
export default async function EditAdvisorPage(props: { params: Promise<{ site: string; id: string }> }) {
  const { site: slug, id } = await props.params;
  const context = await requireSiteAccess(slug, "advisors.manage");
  if (!UUID.test(id)) notFound();
  const { site } = context;
  const advisor = await loadAdvisorForChair(site.id, id);
  if (!advisor) notFound();
  const [setup, address, origin, industries] = await Promise.all([loadSetup(site.id), primaryAddress(site), publicOrigin(site), loadIndustries()]);
  const name = advisor.live.name || advisor.email;
  const path = `/trusted-advisors/${advisor.slug}`;
  const previewHref = `/preview/${site.slug}/trusted-advisors/${advisor.id}`;
  // Saving or approving changes what is stored, so the form starts again from it.
  const version = `${advisor.id}:${advisor.pending ? String(advisor.pending.at?.getTime() ?? "") : "none"}`;
  return (
    <>
      <a className="ap-back" href={`/dashboard/${site.slug}/trusted-advisors`}>
        All Trusted Advisors
      </a>
      {/* Outside the form, which starts again when changes are approved: the confirmation stays. */}
      <ReviewDecision>
        <AdvisorForm
          key={version}
          mode={{ kind: "chair", siteSlug: site.slug, advisorId: advisor.id }}
          kicker={address}
          title={name}
          previewHref={previewHref}
          start={advisor.start}
          professions={setup.draft.professions}
          industries={industries}
          photoUrl={advisor.photoUrl}
          resourceTypes={advisor.resourceTypes}
          contactShown={advisor.contactShown}
          visitorSees={visitorRows(advisor.live, advisor.contactShown)}
          above={
            <ReviewPanel
              siteSlug={site.slug}
              advisorId={advisor.id}
              name={name}
              pending={
                advisor.pending
                  ? { parts: advisor.pending.parts, sentOn: advisor.pending.at ? formatLongDate(advisor.pending.at, site.timeZone) : "" }
                  : null
              }
              previewHref={previewHref}
            />
          }
          sideTop={
            <YourPageCard
              title="Their page"
              live={setup.isPublished}
              address={`${address}${path}`}
              url={`${origin}${path}`}
              note={advisor.membersOnly ? "Members only: visitors need your private link to open it." : advisor.status === "invited" ? `Invited as ${advisor.email}. They have not signed in yet.` : undefined}
            />
          }
        />
      </ReviewDecision>
    </>
  );
}
