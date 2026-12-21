"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fieldErrors, uuid } from "@/features/leads/rules";
import { assertSiteAccess, NotAllowedError, type SiteContext } from "@/server/auth/guards";
import { connectAiKey, LandingKeyError, removeAiKey } from "./keys";
import { editSchema, generateSchema, MEETING_MODES, PROVIDER_INFO, PROVIDERS, searchTextSchema } from "./rules";
import {
  checkOwnFeed,
  draftMeetingNote,
  generateLandingPage,
  LandingError,
  promotedFor,
  proposeQuestions,
  publishLandingPage,
  removeLandingPage,
  saveLandingPage,
  saveSearchText,
  unpublishLandingPage,
} from "./store";
import { logError } from "@/server/log";

/**
 * Landing pages actions. Each one proves again, on the server, that the
 * caller may use this site's Landing pages screen and that the feature is
 * on. Keys are for a chair, a co-chair or the super admin only; saving
 * changes the draft, and only "Publish page" changes what visitors see.
 */

export type LandingState = {
  ok: boolean;
  message?: string;
  errors?: Record<string, string>;
  /** A page that was generated or saved. */
  id?: string;
  /** Set once the page is published: the page name visitors use. */
  publishedSlug?: string;
  /** "Ask me a few questions first": what the AI would like to know before it drafts. */
  questions?: string[];
  /** "Draft this wording again": the meeting wording the AI wrote, not yet saved. */
  note?: string;
  /** The page's own feed address as it was kept, once it has been checked. */
  feedUrl?: string;
};

const SOMETHING_WRONG = "Something went wrong. Nothing was changed. Try again.";

function refused(error: unknown): LandingState {
  if (error instanceof LandingError) return { ok: false, message: error.message, errors: error.errors };
  if (error instanceof NotAllowedError || error instanceof LandingKeyError) return { ok: false, message: error.message };
  // The error itself never reaches the screen, and never carries a key: keys stay inside keys.ts and ai-writers.ts.
  logError("A Landing pages action failed", error);
  return { ok: false, message: SOMETHING_WRONG };
}

async function editor(slug: string): Promise<SiteContext> {
  return assertSiteAccess(z.string().min(1).max(63).parse(slug), "landing_pages.edit");
}

function refresh(context: SiteContext) {
  revalidatePath(`/dashboard/${context.site.slug}/landing-pages`, "layout");
}

const provider = z.enum(PROVIDERS);

/** "Connect": tests the key against the service, then stores it encrypted. */
export async function connectAiKeyAction(slug: string, which: string, secret: string): Promise<LandingState> {
  try {
    const context = await editor(slug);
    const input = z.object({ provider, secret: z.string().max(500) }).parse({ provider: which, secret });
    await connectAiKey(context, input.provider, input.secret);
    refresh(context);
    return { ok: true, message: `Connected. ${PROVIDER_INFO[input.provider].name} can now draft your landing pages.` };
  } catch (error) {
    return refused(error);
  }
}

export async function removeAiKeyAction(slug: string, which: string): Promise<LandingState> {
  try {
    const context = await editor(slug);
    const chosen = provider.parse(which);
    await removeAiKey(context, chosen);
    refresh(context);
    return { ok: true, message: `Removed. Your ${PROVIDER_INFO[chosen].keyLabel} is no longer stored. Published pages stay up.` };
  } catch (error) {
    return refused(error);
  }
}

/**
 * "Ask me a few questions first": the AI asks what only the chair knows
 * about this audience and this meeting. Nothing is saved.
 */
export async function askLandingQuestionsAction(slug: string, values: unknown): Promise<LandingState> {
  try {
    const context = await editor(slug);
    const parsed = generateSchema.safeParse(values);
    if (!parsed.success) return { ok: false, message: "No questions yet. Check the fields marked below.", errors: fieldErrors(parsed.error) };
    const questions = await proposeQuestions(context, parsed.data);
    return { ok: true, questions, message: "Answer the ones that help, then choose Generate draft. You can leave any of them empty." };
  } catch (error) {
    return refused(error);
  }
}

/** "Generate draft": the AI drafts the page with the chair's key, and it is saved as a draft. */
export async function generateLandingAction(slug: string, values: unknown): Promise<LandingState> {
  try {
    const context = await editor(slug);
    const parsed = generateSchema.safeParse(values);
    if (!parsed.success) return { ok: false, message: "Nothing was generated yet. Check the fields marked below.", errors: fieldErrors(parsed.error) };
    const id = await generateLandingPage(context, parsed.data);
    refresh(context);
    return { ok: true, id, message: "Saved as a draft. Review it, then publish it when you are ready." };
  } catch (error) {
    return refused(error);
  }
}

async function save(context: SiteContext, id: unknown, values: unknown): Promise<{ savedId: string; feedUrl: string } | { refusal: LandingState }> {
  const parsed = editSchema.safeParse(values);
  if (!parsed.success) return { refusal: { ok: false, message: "Nothing was saved yet. Check the fields marked below.", errors: fieldErrors(parsed.error) } };
  const savedId = uuid.parse(id);
  // A feed address somebody typed is tried before it is kept.
  const articles = await checkOwnFeed(context.site.id, savedId, parsed.data.articles);
  // The meeting the page promotes with these choices: meeting wording the chair rewrote or kept is tied to it.
  const promotes = await promotedFor(context.site, context.features, savedId, parsed.data.meeting);
  await saveLandingPage({ siteId: context.site.id, id: savedId, values: { ...parsed.data, articles }, actorUserId: context.viewer.userId, promotes });
  return { savedId, feedUrl: articles.url };
}

const meetingChoice = z.object({ mode: z.enum(MEETING_MODES), meetingId: z.union([z.literal(""), uuid]) });

/**
 * "Draft this wording again": the AI writes the meeting wording alone,
 * from the meeting and its speaker as they are now. It comes back to the
 * review screen unsaved, for the chair to read and change first.
 */
export async function draftMeetingNoteAction(slug: string, id: string, meeting: unknown): Promise<LandingState> {
  try {
    const context = await editor(slug);
    const note = await draftMeetingNote(context, uuid.parse(id), meetingChoice.parse(meeting));
    return { ok: true, note, message: "New wording drafted. Read it, change what you like, then save or publish." };
  } catch (error) {
    return refused(error);
  }
}

/** "Save draft", and what "Preview page" does first. */
export async function saveLandingAction(slug: string, id: string, values: unknown): Promise<LandingState> {
  try {
    const context = await editor(slug);
    const saved = await save(context, id, values);
    if ("refusal" in saved) return saved.refusal;
    refresh(context);
    return { ok: true, id: saved.savedId, feedUrl: saved.feedUrl, message: "Draft saved. Visitors see your changes once you publish." };
  } catch (error) {
    return refused(error);
  }
}

/** "Publish page": saves what is on the screen, then makes it what visitors see. */
export async function publishLandingAction(slug: string, id: string, values: unknown): Promise<LandingState> {
  try {
    const context = await editor(slug);
    const saved = await save(context, id, values);
    if ("refusal" in saved) return saved.refusal;
    const published = await publishLandingPage({ siteId: context.site.id, id: saved.savedId, actorUserId: context.viewer.userId });
    refresh(context);
    return { ok: true, id: saved.savedId, feedUrl: saved.feedUrl, publishedSlug: published.slug, message: "Published. This is now what visitors see." };
  } catch (error) {
    return refused(error);
  }
}

export async function unpublishLandingAction(slug: string, id: string): Promise<LandingState> {
  try {
    const context = await editor(slug);
    await unpublishLandingPage({ siteId: context.site.id, id: uuid.parse(id), actorUserId: context.viewer.userId });
    refresh(context);
    return { ok: true, message: "Taken down. Visitors can no longer open the page. Your draft is kept." };
  } catch (error) {
    return refused(error);
  }
}

export async function removeLandingAction(slug: string, id: string): Promise<LandingState> {
  try {
    const context = await editor(slug);
    await removeLandingPage({ siteId: context.site.id, id: uuid.parse(id), actorUserId: context.viewer.userId });
    refresh(context);
    return {
      ok: true,
      message: "Deleted. Visitors who open its old link are sent to your main site. The people who asked for an interview from it are still on your Guests & leads board.",
    };
  } catch (error) {
    return refused(error);
  }
}

/** "Search and share text" on the Landing pages screen. */
export async function saveSearchTextAction(slug: string, id: string, values: unknown): Promise<LandingState> {
  try {
    const context = await editor(slug);
    const parsed = searchTextSchema.safeParse(values);
    if (!parsed.success) return { ok: false, message: "Nothing was saved yet. Check the fields marked below.", errors: fieldErrors(parsed.error) };
    await saveSearchText({ siteId: context.site.id, id: uuid.parse(id), ...parsed.data });
    refresh(context);
    return { ok: true, id, message: "Saved to the draft. Visitors see it once you publish the page." };
  } catch (error) {
    return refused(error);
  }
}
