"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fieldErrors, uuid } from "@/features/leads/rules";
import { assertSiteAccess, NotAllowedError, type SiteContext } from "@/server/auth/guards";
import { UploadError } from "@/server/files";
import { hashCode } from "./access";
import { codeProblem, speakerSchema, SUBMISSION_PARTS } from "./rules";
import { emailSpeakerLink, tellSpeakerApproved } from "./notify";
import {
  approveSubmission,
  attachEvent,
  attachMeeting,
  createSpeaker,
  detachSpeaker,
  discardSubmission,
  newMembersKey,
  publishSpeaker,
  removeSpeaker,
  saveSpeaker,
  setAttachmentTalk,
  setShowPast,
  setSpeakerAccess,
  setSpeakerCode,
  SpeakerError,
  unpublishSpeaker,
  uploadSpeakerFile,
} from "./store";
import { logError } from "@/server/log";

/**
 * Speakers actions. Each one proves again, on the server, that the caller
 * may edit this site's speaker pages and that the feature is on. Saving
 * changes the draft; only Publish changes what visitors see.
 */

export type SpeakerState = {
  ok: boolean;
  message?: string;
  errors?: Record<string, string>;
  id?: string;
  publishedSlug?: string;
};

const SOMETHING_WRONG = "Something went wrong. Nothing was changed. Try again.";

function refused(error: unknown): SpeakerState {
  if (error instanceof SpeakerError) return { ok: false, message: error.message, errors: error.errors };
  if (error instanceof NotAllowedError || error instanceof UploadError) return { ok: false, message: error.message };
  logError("A Speakers action failed", error);
  return { ok: false, message: SOMETHING_WRONG };
}

async function editor(slug: string): Promise<SiteContext> {
  return assertSiteAccess(z.string().min(1).max(63).parse(slug), "speakers.edit");
}

function refresh(context: SiteContext) {
  revalidatePath(`/dashboard/${context.site.slug}/speakers`, "layout");
}

const talkId = z.string().regex(/^[a-z0-9]{6,32}$/);

/** "Add a speaker": a new page with just the name, opened for editing. */
export async function addSpeakerAction(slug: string, name: string): Promise<SpeakerState> {
  try {
    const context = await editor(slug);
    const id = await createSpeaker({ siteId: context.site.id, name: z.string().max(400).parse(name), actorUserId: context.viewer.userId });
    refresh(context);
    return { ok: true, id };
  } catch (error) {
    return refused(error);
  }
}

async function save(context: SiteContext, id: string, values: unknown): Promise<SpeakerState | null> {
  const parsed = speakerSchema.safeParse(values);
  if (!parsed.success) return { ok: false, message: "Nothing was saved yet. Check the fields marked below.", errors: fieldErrors(parsed.error) };
  await saveSpeaker({ siteId: context.site.id, id: uuid.parse(id), values: parsed.data, actorUserId: context.viewer.userId });
  return null;
}

/** "Save draft", and what "Preview page" does first. */
export async function saveSpeakerAction(slug: string, id: string, values: unknown): Promise<SpeakerState> {
  try {
    const context = await editor(slug);
    const refusal = await save(context, id, values);
    if (refusal) return refusal;
    refresh(context);
    return { ok: true, id, message: "Draft saved. Visitors see your changes once you publish." };
  } catch (error) {
    return refused(error);
  }
}

/** "Publish": saves what is on the screen, then makes it what visitors see. */
export async function publishSpeakerAction(slug: string, id: string, values: unknown): Promise<SpeakerState> {
  let saved = false;
  try {
    const context = await editor(slug);
    const refusal = await save(context, id, values);
    if (refusal) return refusal;
    saved = true;
    const published = await publishSpeaker({ siteId: context.site.id, id: uuid.parse(id), actorUserId: context.viewer.userId });
    refresh(context);
    return { ok: true, id, publishedSlug: published.slug, message: "Published. This is now what visitors see." };
  } catch (error) {
    // The draft was saved even though it could not be published yet.
    return { ...refused(error), id: saved ? id : undefined };
  }
}

export async function unpublishSpeakerAction(slug: string, id: string): Promise<SpeakerState> {
  try {
    const context = await editor(slug);
    await unpublishSpeaker({ siteId: context.site.id, id: uuid.parse(id), actorUserId: context.viewer.userId });
    refresh(context);
    return { ok: true, message: "Taken down. Visitors can no longer open the page. Your draft is kept." };
  } catch (error) {
    return refused(error);
  }
}

export async function removeSpeakerAction(slug: string, id: string): Promise<SpeakerState> {
  try {
    const context = await editor(slug);
    await removeSpeaker({ siteId: context.site.id, id: uuid.parse(id), actorUserId: context.viewer.userId });
    refresh(context);
    return { ok: true, message: "Removed. The people who asked through the page are still on your Guests & leads board." };
  } catch (error) {
    return refused(error);
  }
}

export type UploadState = { ok: boolean; message?: string; file?: { fileId: string; url: string; title: string; type: "pdf" | "powerpoint" | "word" | "excel" | "link" } };

/** "Upload a photo", "Upload a file" and the meeting photos. The file is kept now; the page uses it once saved. */
export async function uploadSpeakerFileAction(slug: string, formData: FormData): Promise<UploadState> {
  try {
    const context = await editor(slug);
    const kind = z.enum(["photo", "resource", "recap"]).parse(formData.get("kind"));
    const file = formData.get("file");
    if (!(file instanceof File)) return { ok: false, message: "Choose a file to upload." };
    const saved = await uploadSpeakerFile({ siteId: context.site.id, kind, file, uploadedByUserId: context.viewer.userId });
    return { ok: true, file: saved };
  } catch (error) {
    const state = refused(error);
    return { ok: false, message: state.message };
  }
}

/** "Attach to a meeting or event". An event only takes speakers while Events is switched on for the site. */
export async function attachMeetingAction(
  slug: string,
  speakerId: string,
  targetId: string,
  chosenTalk: string | null,
  kind: "meeting" | "event" = "meeting",
): Promise<SpeakerState> {
  try {
    const context = await editor(slug);
    const base = {
      siteId: context.site.id,
      speakerId: uuid.parse(speakerId),
      talkId: chosenTalk ? talkId.parse(chosenTalk) : null,
      actorUserId: context.viewer.userId,
    };
    if (z.enum(["meeting", "event"]).parse(kind) === "event") {
      if (!context.features.isOn("events")) throw new NotAllowedError("Events are not switched on for your site.");
      await attachEvent({ ...base, eventId: uuid.parse(targetId) });
      refresh(context);
      return { ok: true, message: "Attached. The event page shows this speaker once this page is published." };
    }
    await attachMeeting({ ...base, meetingPageId: uuid.parse(targetId) });
    refresh(context);
    return { ok: true, message: "Attached. The meeting page shows Meet the speaker once this page is published." };
  } catch (error) {
    return refused(error);
  }
}

export async function detachAction(slug: string, attachmentId: string): Promise<SpeakerState> {
  try {
    const context = await editor(slug);
    await detachSpeaker({ siteId: context.site.id, attachmentId: uuid.parse(attachmentId), actorUserId: context.viewer.userId });
    refresh(context);
    return { ok: true, message: "Detached." };
  } catch (error) {
    return refused(error);
  }
}

export async function setAttachmentTalkAction(slug: string, attachmentId: string, chosenTalk: string): Promise<SpeakerState> {
  try {
    const context = await editor(slug);
    await setAttachmentTalk({ siteId: context.site.id, attachmentId: uuid.parse(attachmentId), talkId: talkId.parse(chosenTalk) });
    refresh(context);
    return { ok: true };
  } catch (error) {
    return refused(error);
  }
}

export async function setSpeakerAccessAction(slug: string, id: string, on: boolean): Promise<SpeakerState> {
  try {
    const context = await editor(slug);
    await setSpeakerAccess({ siteId: context.site.id, id: uuid.parse(id), on: z.boolean().parse(on), actorUserId: context.viewer.userId });
    refresh(context);
    return { ok: true };
  } catch (error) {
    return refused(error);
  }
}

/** "Set code". The code is hashed here and never stored, logged or shown as typed. */
export async function setSpeakerCodeAction(slug: string, id: string, code: string): Promise<SpeakerState> {
  try {
    const context = await editor(slug);
    const typed = z.string().max(200).parse(code).trim();
    const problem = codeProblem(typed);
    if (problem) return { ok: false, message: problem, errors: { code: problem } };
    await setSpeakerCode({ siteId: context.site.id, id: uuid.parse(id), codeHash: await hashCode(typed), actorUserId: context.viewer.userId });
    refresh(context);
    return { ok: true, message: "Code saved. Send it to the speaker apart from the link. The old code no longer works." };
  } catch (error) {
    return refused(error);
  }
}

/** "Email the link": the speaker's link, in the chair's name. Never the code. */
export async function emailSpeakerLinkAction(slug: string, id: string, email: string): Promise<SpeakerState> {
  try {
    const context = await editor(slug);
    const { to } = await emailSpeakerLink({ site: context.site, id: uuid.parse(id), email: z.string().max(254).parse(email), actorUserId: context.viewer.userId });
    refresh(context);
    return { ok: true, message: `Link emailed to ${to}. Send the code apart from it, by text or phone.` };
  } catch (error) {
    return refused(error);
  }
}

export async function newMembersKeyAction(slug: string, id: string): Promise<SpeakerState & { key?: string }> {
  try {
    const context = await editor(slug);
    const key = await newMembersKey({ siteId: context.site.id, id: uuid.parse(id), actorUserId: context.viewer.userId });
    refresh(context);
    return { ok: true, key, message: "New private link made. The old link no longer opens members-only resources." };
  } catch (error) {
    return refused(error);
  }
}

export async function setShowPastAction(slug: string, on: boolean): Promise<SpeakerState> {
  try {
    const context = await editor(slug);
    await setShowPast({ siteId: context.site.id, on: z.boolean().parse(on), actorUserId: context.viewer.userId });
    refresh(context);
    return { ok: true };
  } catch (error) {
    return refused(error);
  }
}

const parts = z.array(z.enum(SUBMISSION_PARTS)).min(1).max(SUBMISSION_PARTS.length);

export async function approveSubmissionAction(slug: string, id: string, chosen: string[]): Promise<SpeakerState> {
  try {
    const context = await editor(slug);
    await approveSubmission({ siteId: context.site.id, id: uuid.parse(id), parts: parts.parse(chosen), actorUserId: context.viewer.userId });
    await tellSpeakerApproved(context.site, uuid.parse(id));
    refresh(context);
    return { ok: true, message: "Added to your draft. Publish the page to show it to visitors." };
  } catch (error) {
    return refused(error);
  }
}

export async function discardSubmissionAction(slug: string, id: string, chosen: string[]): Promise<SpeakerState> {
  try {
    const context = await editor(slug);
    await discardSubmission({ siteId: context.site.id, id: uuid.parse(id), parts: parts.parse(chosen), actorUserId: context.viewer.userId });
    refresh(context);
    return { ok: true, message: "Discarded. Your page is unchanged." };
  } catch (error) {
    return refused(error);
  }
}
