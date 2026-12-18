import { notFound } from "next/navigation";
import { GetStarted } from "@/features/onboarding/GetStarted";
import { STEP_INFO, stepToShow } from "@/features/onboarding/rules";
import { loadOnboarding, loadOnboardingState, loadPublishPlan, onboardingAccess } from "@/features/onboarding/store";
import { requireSiteAccess } from "@/server/auth/guards";

/**
 * Each step has a page title of its own, so a screen reader says where a
 * save led. It names the step that is shown, which is worked out the way
 * the page below works it out, behind the same check: nobody learns a
 * step's name from a site that is not theirs.
 */
export async function generateMetadata(props: { params: Promise<{ site: string }>; searchParams: Promise<{ step?: string }> }) {
  const { site: slug } = await props.params;
  const context = await requireSiteAccess(slug, "site.settings");
  const access = onboardingAccess(context);
  const state = access ? await loadOnboardingState(context.site.id, access.memberId) : null;
  const step = access && state ? stepToShow({ status: state.status, steps: access.steps, completed: state.completedSteps, asked: (await props.searchParams).step }) : null;
  return { title: step ? `Get started: ${STEP_INFO[step].title}` : "Get started" };
}

/**
 * Get started: a chair's or co-chair's own first set-up. Not drawn in the
 * design files. Anyone it is not for (an assistant, the super admin on a
 * site they do not chair, a chair who was here before it existed) gets
 * "not found", as does every site with the switch off.
 */
export default async function GetStartedPage(props: {
  params: Promise<{ site: string }>;
  searchParams: Promise<{ step?: string }>;
}) {
  const { site: slug } = await props.params;
  const context = await requireSiteAccess(slug, "site.settings");
  const view = await loadOnboarding(context);
  if (!view) notFound();

  // Once set-up is finished the screen says so, whatever step was asked for.
  const step = stepToShow({ status: view.status, steps: view.steps, completed: view.completedSteps, asked: (await props.searchParams).step });
  const plan = step === "review" ? await loadPublishPlan(context, view) : null;

  return (
    <GetStarted
      slug={context.site.slug}
      view={view}
      step={step}
      plan={plan}
      next={{
        frontPage: context.can("front_page.edit"),
        chairPage: context.can("chair_page.edit"),
        meetings: context.can("meetings.edit"),
        team: context.can("site.team"),
        landingPages: context.can("landing_pages.edit"),
        leads: context.can("leads.work"),
        coChairs: context.features.isOn("co_chairs"),
      }}
    />
  );
}
