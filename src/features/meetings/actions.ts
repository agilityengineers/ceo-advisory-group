"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fieldErrors, uuid } from "@/features/leads/rules";
import { assertSiteAccess, NotAllowedError, type SiteContext } from "@/server/auth/guards";
import { UploadError } from "@/server/files";
import { replaceSiteProgramPdf, restoreDefaultProgramPdf } from "@/server/program-pdfs";
import { meetingSchema } from "./rules";
import { MeetingError, publishMeeting, removeMeeting, saveMeeting, setTimeZone, unpublishMeeting } from "./store";
import { logError } from "@/server/log";

/**
 * Group meeting pages actions. Each one proves again, on the server, that
 * the caller may edit this site's meeting pages and that the feature is
 * on. Saving changes the draft; only "Publish page" changes what visitors see.
 */

export type MeetingState = {
  ok: boolean;
  message?: string;
  errors?: Record<string, string>;
  /** The page that was saved: a new page gets its id here. */
  id?: string;
  /** Set once the page is published: the page name visitors use. */
  publishedSlug?: string;
};

const SOMETHING_WRONG = "Something went wrong. Nothing was changed. Try again.";

function refused(error: unknown): MeetingState {
  if (error instanceof MeetingError) return { ok: false, message: error.message, errors: error.errors };
  if (error instanceof NotAllowedError || error instanceof UploadError) return { ok: false, message: error.message };
  logError("A Group meeting pages action failed", error);
  return { ok: false, message: SOMETHING_WRONG };
}

async function editor(slug: string): Promise<SiteContext> {
  return assertSiteAccess(z.string().min(1).max(63).parse(slug), "meetings.edit");
}

function refresh(context: SiteContext) {
  revalidatePath(`/dashboard/${context.site.slug}/meetings`, "layout");
}

const idOrNull = z.union([uuid, z.null()]);

async function save(context: SiteContext, id: unknown, values: unknown): Promise<{ savedId: string } | { refusal: MeetingState }> {
  const parsed = meetingSchema.safeParse(values);
  if (!parsed.success) {
    return { refusal: { ok: false, message: "Nothing was saved yet. Check the fields marked below.", errors: fieldErrors(parsed.error) } };
  }
  const savedId = await saveMeeting({ siteId: context.site.id, id: idOrNull.parse(id), values: parsed.data, actorUserId: context.viewer.userId });
  return { savedId };
}

/** "Save draft", and what "Preview page" does first. */
export async function saveMeetingAction(slug: string, id: string | null, values: unknown): Promise<MeetingState> {
  try {
    const context = await editor(slug);
    const saved = await save(context, id, values);
    if ("refusal" in saved) return saved.refusal;
    refresh(context);
    return { ok: true, id: saved.savedId, message: "Draft saved. Visitors see your changes once you publish." };
  } catch (error) {
    return refused(error);
  }
}

/** "Publish page": saves what is on the screen, then makes it what visitors see. */
export async function publishMeetingAction(slug: string, id: string | null, values: unknown): Promise<MeetingState> {
  let savedId: string | undefined;
  try {
    const context = await editor(slug);
    const saved = await save(context, id, values);
    if ("refusal" in saved) return saved.refusal;
    savedId = saved.savedId;
    const published = await publishMeeting({ siteId: context.site.id, id: savedId, actorUserId: context.viewer.userId });
    refresh(context);
    return { ok: true, id: savedId, publishedSlug: published.slug, message: "Published. This is now what visitors see." };
  } catch (error) {
    // The draft was saved even though it could not be published yet.
    return { ...refused(error), id: savedId };
  }
}

export async function unpublishMeetingAction(slug: string, id: string): Promise<MeetingState> {
  try {
    const context = await editor(slug);
    await unpublishMeeting({ siteId: context.site.id, id: uuid.parse(id), actorUserId: context.viewer.userId });
    refresh(context);
    return { ok: true, message: "Taken down. Visitors can no longer open the page. Your draft is kept." };
  } catch (error) {
    return refused(error);
  }
}

export async function removeMeetingAction(slug: string, id: string): Promise<MeetingState> {
  try {
    const context = await editor(slug);
    await removeMeeting({ siteId: context.site.id, id: uuid.parse(id), actorUserId: context.viewer.userId });
    refresh(context);
    return { ok: true, message: "Removed. The people who asked about it are still on your Guests & leads board." };
  } catch (error) {
    return refused(error);
  }
}

export async function setTimeZoneAction(slug: string, timeZone: string): Promise<MeetingState> {
  try {
    const context = await editor(slug);
    await setTimeZone({ siteId: context.site.id, timeZone: z.string().max(64).parse(timeZone), actorUserId: context.viewer.userId });
    revalidatePath(`/dashboard/${context.site.slug}`, "layout");
    return { ok: true, message: "Saved. Meeting times are now shown in this time zone." };
  } catch (error) {
    return refused(error);
  }
}

/** "Replace a PDF": the site's own overview for one program, as a file or a link. */
export async function replaceProgramPdfAction(slug: string, _previous: MeetingState, formData: FormData): Promise<MeetingState> {
  try {
    const context = await editor(slug);
    const file = formData.get("file");
    const link = formData.get("link");
    const replaced = await replaceSiteProgramPdf({
      siteId: context.site.id,
      programId: z.string().min(1).max(20).parse(formData.get("programId")),
      file: file instanceof File ? file : null,
      link: typeof link === "string" ? link.slice(0, 2000) : null,
      actorUserId: context.viewer.userId,
    });
    refresh(context);
    return { ok: true, message: `Saved. Your ${replaced.programName} pages now use this overview.` };
  } catch (error) {
    return refused(error);
  }
}

export async function restoreProgramPdfAction(slug: string, programId: string): Promise<MeetingState> {
  try {
    const context = await editor(slug);
    await restoreDefaultProgramPdf({ siteId: context.site.id, programId: z.string().min(1).max(20).parse(programId), actorUserId: context.viewer.userId });
    refresh(context);
    return { ok: true, message: "Done. Your pages use the standard overview again." };
  } catch (error) {
    return refused(error);
  }
}
