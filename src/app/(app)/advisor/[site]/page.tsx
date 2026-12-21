import { AdvisorForm } from "@/features/advisors/AdvisorForm";
import { YourPageCard } from "@/features/advisors/parts";
import { joinNames } from "@/features/advisors/rules";
import { loadSelf } from "@/features/advisors/self";
import { publicOrigin } from "@/features/front-page/metadata";
import { DEFAULT_LOGO } from "@/features/front-page/settings";
import { loadFrontPage } from "@/features/front-page/store";
import { requireAdvisorAccess } from "@/server/auth/advisor-access";
import { env } from "@/server/env";
import { loadIndustries } from "@/server/industries";
import { DashboardShell } from "@/ui/DashboardShell";
import { SignOut } from "@/ui/SignOut";

export const metadata = { title: "My profile" };

/* eslint-disable @next/next/no-img-element */

/**
 * A Trusted Advisor's own dashboard. Design file: AdvisorDashboard.dc.html.
 * Its own small navigation, the advisor's profile, and nothing else of
 * the site. Everything is read through the advisor's own door.
 */
export default async function AdvisorDashboardPage(props: { params: Promise<{ site: string }> }) {
  const { site: slug } = await props.params;
  const access = await requireAdvisorAccess(slug);
  const [self, origin, frontPage, industries] = await Promise.all([loadSelf(access), publicOrigin(access.site), loadFrontPage(access.site.id), loadIndustries()]);
  const { facts } = self;
  const chairNames = joinNames(self.chairNames, "and") || "your chair";
  const chairName = joinNames(self.chairNames, "or") || "your chair";
  // The group as visitors know it: the advisor's screen never shows the Vistage name or number.
  const group = facts.group?.named ? facts.group.name : null;
  const kind = facts.vistage ? "Vistage Trusted Advisor group" : "Trusted Advisor group";
  const previewHref = `/advisor/${access.site.slug}/preview`;
  // The page itself, once visitors can open it without the members' private link.
  const open = facts.isPublished && !facts.page.membersOnly && !self.membersOnly;
  const live = facts.isPublished;
  const { logo } = frontPage.published;

  return (
    <DashboardShell
      viewer={access.viewer}
      whoName={self.start.name || access.viewer.name}
      roleLabel="Trusted Advisor"
      brandName={access.site.name}
      logo={{ src: logo.src, show: logo.show, whiteBackground: logo.background === "white", isDefault: logo.src === DEFAULT_LOGO }}
      navLabel="Your profile"
      nav={[
        {
          label: "",
          links: [
            { href: `/advisor/${access.site.slug}`, label: "My profile", exact: true },
            { href: open ? self.pageUrl : previewHref, label: "View my page" },
            ...(live ? [{ href: `${origin}/trusted-advisors`, label: "All Trusted Advisors" }] : []),
          ],
        },
      ]}
      navEnd={<SignOut provider={env().AUTH_PROVIDER} to="/advisor/sign-in" className="ap-signout" />}
    >
      <AdvisorForm
        mode={{ kind: "advisor", siteSlug: access.site.slug, reviewChanges: facts.reviewChanges, advisorsChoose: facts.advisorsChoose, chairName, hasPending: self.hasPending }}
        kicker={`${group} · Trusted Advisors`}
        title="My profile"
        previewHref={previewHref}
        start={self.start}
        professions={facts.professions}
        industries={industries}
        photoUrl={self.photoUrl}
        resourceTypes={self.resourceTypes}
        contactShown={self.contactShown}
        visitorSees={self.visitorSees}
        sideTop={
          <YourPageCard
            title="Your page"
            live={live}
            address={self.pageAddress}
            url={self.pageUrl}
            note={
              !live
                ? "Your chair has not published the Trusted Advisors page yet."
                : self.membersOnly || facts.page.membersOnly
                  ? "Your page is for members only: visitors need your chair's private link to open it."
                  : undefined
            }
          />
        }
        sideBottom={
          <section className="card" aria-labelledby="yg-h">
            <h2 className="h2" id="yg-h">
              Your group
            </h2>
            <div className="ap-group">
              {facts.vistage ? (
                <div className="ap-group-logo">
                  <img src="/brand/vistage-logo.png" alt="Vistage" />
                </div>
              ) : null}
              <div className="ap-group-text">
                {group ? (
                  <>
                    <strong>{group}</strong>, a {kind} chaired by {chairNames}.
                  </>
                ) : (
                  <>
                    A {kind} chaired by {chairNames}.
                  </>
                )}
              </div>
            </div>
            <p className="help">You can edit your own profile. Everything else on the site is managed by your chair.</p>
          </section>
        }
      />
    </DashboardShell>
  );
}
