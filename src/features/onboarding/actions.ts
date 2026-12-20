"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { ProfileError, profileSchema, saveProfile } from "@/features/settings/profile";
import { loadProfile } from "@/features/settings/queries";
import { assertSiteAccess, NotAllowedError, type SiteContext } from "@/server/auth/guards";
import { UploadError } from "@/server/files";
import { logError } from "@/server/log";
import {
  fieldErrors,
  finishNeeds,
  groupsSchema,
  listOf,
  logisticsProblems,
  logisticsSchema,
  MAX_MADE_MEETINGS,
  nextStep,
  websiteSchema,
  type StepKey,
} from "./rules";
import {
  finishOnboarding,
  loadOnboardingState,
  markStep,
  onboardingAccess,
  OnboardingError,
  saveGroupsStep,
  saveLogisticsStep,
  saveWebsiteStep,
  setAside,
} from "./store";

/**
 * Get started actions. Each one proves again, on the server, that the
 * caller is a chair or co-chair of this site working on their own
 * set-up, that the switch is on, and that they may use the screen the
 * step writes to. A step saves through the same store functions as that
 * screen, then sends the chair on to the next step.
 */

export type StepState = {
  ok: boolean;
  message?: string;
  errors?: Record<string, string>;
  /** When a save was refused. New each time, so the same words said twice are heard twice. */
  at?: number;
};

const SOMETHING_WRONG = "Something went wrong. Nothing was changed. Try again.";
const NOT_SAVED = "Nothing was saved yet. Check the fields marked below.";

const slugSchema = z.string().min(1).max(63);
const uuid = z.uuid();

type Starter = { context: SiteContext; memberId: string; steps: StepKey[] };

/** The chair whose set-up this is. Anyone else is refused, as they would be on any screen that is not theirs. */
async function starter(slug: string, step?: StepKey): Promise<Starter> {
  const context = await assertSiteAccess(slugSchema.parse(slug), "site.settings");
  const access = onboardingAccess(context);
  if (!access || (step && !access.steps.includes(step))) throw new NotAllowedError();
  if (!(await loadOnboardingState(context.site.id, access.memberId))) throw new NotAllowedError();
  return { context, ...access };
}

/** A save that was not made, or not all made, with what to mark. */
function no(message: string, errors?: Record<string, string>): StepState {
  return { ok: false, message, errors, at: Date.now() };
}

function refused(error: unknown): StepState {
  if (error instanceof OnboardingError) return no(error.message, error.errors);
  if (error instanceof NotAllowedError || error instanceof ProfileError) return no(error.message);
  logError("A Get started action failed", error);
  return no(SOMETHING_WRONG);
}

const stepPath = (slug: string, step: StepKey | null) => `/dashboard/${slug}/get-started${step ? `?step=${step}` : ""}`;

/** The dashboard is read again (the name in the menu may have changed), then the chair goes on to the next step. */
function onward(who: Starter, from: StepKey): never {
  revalidatePath(`/dashboard/${who.context.site.slug}`, "layout");
  redirect(stepPath(who.context.site.slug, nextStep(who.steps, from)));
}

const text = (formData: FormData, name: string) => {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
};

/** What a step's screen sent, or an empty record when it cannot be read, so every missing answer is named by its own field. */
function sent(formData: FormData): unknown {
  try {
    const data: unknown = JSON.parse(text(formData, "data"));
    return data && typeof data === "object" ? data : {};
  } catch {
    return {};
  }
}

/** "About you": the chair's own profile, the same fields Profile & integrations saves. */
export async function saveAboutAction(slug: string, _previous: StepState, formData: FormData): Promise<StepState> {
  let who: Starter;
  try {
    who = await starter(slug, "about");
    const parsed = profileSchema.safeParse({
      firstName: text(formData, "firstName"),
      lastName: text(formData, "lastName"),
      title: text(formData, "title"),
      company: text(formData, "company"),
      phone: text(formData, "phone"),
      publicEmail: text(formData, "publicEmail").trim(),
      cityState: text(formData, "cityState"),
      linkedinUrl: text(formData, "linkedinUrl"),
      bookingUrl: text(formData, "bookingUrl"),
      shortBio: text(formData, "shortBio"),
    });
    if (!parsed.success) return no(NOT_SAVED, fieldErrors(parsed.error));
    const errors: Record<string, string> = {};
    if (!parsed.data.firstName) errors.firstName = "Enter your first name.";
    if (!parsed.data.lastName) errors.lastName = "Enter your last name.";
    if (Object.keys(errors).length > 0) return no(NOT_SAVED, errors);

    const photo = formData.get("photo");
    try {
      await saveProfile({
        siteId: who.context.site.id,
        memberId: who.memberId,
        values: parsed.data,
        photo: photo instanceof File ? photo : null,
        actorUserId: who.context.viewer.userId,
      });
    } catch (error) {
      if (error instanceof UploadError) return no("Nothing was saved yet. Check the photo.", { photo: error.message });
      throw error;
    }
    await markStep({ siteId: who.context.site.id, memberId: who.memberId, step: "about", done: true });
  } catch (error) {
    return refused(error);
  }
  onward(who, "about");
}

/** "Your groups": the chair's own list, as the Chair page screen keeps it. */
export async function saveGroupsAction(slug: string, _previous: StepState, formData: FormData): Promise<StepState> {
  let who: Starter;
  try {
    who = await starter(slug, "groups");
    if (!who.context.can("chair_page.edit")) throw new NotAllowedError();
    const parsed = groupsSchema.safeParse(sent(formData));
    if (!parsed.success) return no(NOT_SAVED, fieldErrors(parsed.error));
    if (parsed.data.groups.length === 0) {
      return no("Add at least one group, or choose Skip this step.", { groups: "Add at least one group." });
    }
    await saveGroupsStep({
      siteId: who.context.site.id,
      memberId: who.memberId,
      groups: parsed.data.groups,
      actorUserId: who.context.viewer.userId,
      coChairsOn: who.context.features.isOn("co_chairs"),
    });
    await markStep({ siteId: who.context.site.id, memberId: who.memberId, step: "groups", done: true });
  } catch (error) {
    return refused(error);
  }
  onward(who, "groups");
}

/** "When and where you meet": the time zone, the usual meeting, and a draft page for each next-meeting date. */
export async function saveLogisticsAction(slug: string, _previous: StepState, formData: FormData): Promise<StepState> {
  let who: Starter;
  try {
    who = await starter(slug, "logistics");
    if (!who.context.can("meetings.edit")) throw new NotAllowedError();
    const parsed = logisticsSchema.safeParse(sent(formData));
    if (!parsed.success) return no(NOT_SAVED, fieldErrors(parsed.error));
    const errors = logisticsProblems(parsed.data);
    if (Object.keys(errors).length > 0) return no(NOT_SAVED, errors);
    await saveLogisticsStep({
      site: who.context.site,
      memberId: who.memberId,
      values: parsed.data,
      actorUserId: who.context.viewer.userId,
    });
    await markStep({ siteId: who.context.site.id, memberId: who.memberId, step: "logistics", done: true });
  } catch (error) {
    // The time zone and the usual meeting may have been kept even though a date was refused.
    if (error instanceof OnboardingError) revalidatePath(`/dashboard/${slug}`, "layout");
    return refused(error);
  }
  onward(who, "logistics");
}

/** "Your website": the template and footer into the front page's draft, and where the chair's page lives. */
export async function saveWebsiteAction(slug: string, _previous: StepState, formData: FormData): Promise<StepState> {
  let who: Starter;
  try {
    who = await starter(slug, "website");
    const { context } = who;
    if (!context.can("front_page.edit")) throw new NotAllowedError();
    const parsed = websiteSchema.safeParse(sent(formData));
    if (!parsed.success) return no(NOT_SAVED, fieldErrors(parsed.error));
    await saveWebsiteStep({
      editor: {
        siteId: context.site.id,
        userId: context.viewer.userId,
        coChairsOn: context.features.isOn("co_chairs"),
        landingPagesOn: context.features.isOn("ai_landing_pages"),
      },
      memberId: who.memberId,
      values: parsed.data,
      chairPage: context.can("chair_page.edit"),
    });
    await markStep({ siteId: context.site.id, memberId: who.memberId, step: "website", done: true });
  } catch (error) {
    return refused(error);
  }
  onward(who, "website");
}

/**
 * "Publish and finish" and "Finish without publishing". Only the chair's
 * name is needed to finish; a step left for later stays editable on its
 * own screen. What is published is what the chair's screen listed and
 * sent back with the button: never something that began waiting since.
 */
export async function finishAction(slug: string, _previous: StepState, formData: FormData): Promise<StepState> {
  let who: Starter;
  try {
    who = await starter(slug, "review");
    // Only the button that says so publishes: anything else finishes and leaves the drafts as they are.
    const publish = text(formData, "intent") === "publish";
    const listed = {
      frontPage: text(formData, "frontPage") === "yes",
      meetings: text(formData, "meetings").split(",").filter((id) => uuid.safeParse(id).success).slice(0, MAX_MADE_MEETINGS),
    };
    const profile = await loadProfile(who.context.site.id, who.memberId);
    const needs = finishNeeds({ firstName: profile.firstName, lastName: profile.lastName, groupCount: 0 });
    if (needs.length > 0) {
      // A name offered from their account is on the screen but not theirs until the step is saved.
      return no(`Not finished yet. Open About you, check ${listOf(needs)}, and save that step.`);
    }
    await finishOnboarding({ context: who.context, publish: publish ? listed : null });
  } catch (error) {
    return refused(error);
  }
  revalidatePath(`/dashboard/${who.context.site.slug}`, "layout");
  redirect(stepPath(who.context.site.slug, null));
}

/** "Finish later": puts the set-up aside and sends the chair to their usual first screen. */
export async function setAsideAction(slug: string): Promise<void> {
  const who = await starter(slug);
  await setAside({ siteId: who.context.site.id, memberId: who.memberId, actorUserId: who.context.viewer.userId });
  revalidatePath(`/dashboard/${who.context.site.slug}`, "layout");
  redirect("/dashboard");
}
