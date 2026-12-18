import { notFound } from "next/navigation";
import { GetStarted } from "@/features/onboarding/GetStarted";
import { isStepKey, resumeStep, STEP_INFO } from "@/features/onboarding/rules";
import { loadOnboarding, loadPublishPlan } from "@/features/onboarding/store";
import { requireSiteAccess } from "@/server/auth/guards";

/**
 * Each step has a title of its own, so a screen reader says where a save
 * led. It names the step asked for and reads nothing: who may see the
 * screen is decided by the page below.
 */
export async function generateMetadata(props: { searchParams: Promise<{ step?: string }> }) {
  const asked = (await props.searchParams).step;
  return { title: isStepKey(asked) ? `Get started: ${STEP_INFO[asked].title}` : "Get started" };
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

  const asked = (await props.searchParams).step;
  // Once set-up is finished the screen says so, whatever step was asked for.
  const step = view.status === "completed" ? null : isStepKey(asked) && view.steps.includes(asked) ? asked : resumeStep(view.steps, view.completedSteps);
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
      }}
    />
  );
}
