"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertSiteAccess, NotAllowedError } from "@/server/auth/guards";
import { UploadError } from "@/server/files";
import { loadFeedStates, type FeedState } from "./articles";
import {
  addFeed,
  addVideo,
  changeFrontPage,
  changeSchema,
  FrontPageError,
  publish,
  uploadPicture,
  uploadSectionImage,
  type Editor,
} from "./edit";
import { customSectionIdSchema, type FrontPageSettings } from "./settings";
import type { FrontPage } from "./store";
import { logError } from "@/server/log";

/**
 * Front page settings actions. Each one proves again, on the server, that
 * the caller may edit this site's front page. Every change goes into the
 * draft; only "Publish changes" alters what visitors see.
 */

export type FrontPageResult = {
  ok: boolean;
  message?: string;
  /** The draft as it now stands, so the screen shows exactly what was stored. */
  draft?: FrontPageSettings;
  hasChanges?: boolean;
  feeds?: FeedState[];
};

function friendly(error: unknown): string {
  if (error instanceof NotAllowedError || error instanceof FrontPageError || error instanceof UploadError) {
    return error.message;
  }
  logError("A Front page action failed", error);
  return "Something went wrong. Nothing was changed. Try again.";
}

async function editorFor(slug: string): Promise<Editor & { slug: string }> {
  const context = await assertSiteAccess(z.string().min(1).max(63).parse(slug), "front_page.edit");
  return {
    siteId: context.site.id,
    slug: context.site.slug,
    userId: context.viewer.userId,
    coChairsOn: context.features.isOn("co_chairs"),
    landingPagesOn: context.features.isOn("ai_landing_pages"),
  };
}

async function done(editor: Editor & { slug: string }, frontPage: FrontPage, message?: string): Promise<FrontPageResult> {
  // The sidebar shows the logo, so the whole dashboard is read again.
  revalidatePath(`/dashboard/${editor.slug}`, "layout");
  return {
    ok: true,
    message,
    draft: frontPage.draft,
    hasChanges: frontPage.hasChanges,
    feeds: await loadFeedStates(editor.siteId, frontPage.draft.feeds),
  };
}

/** One switch, choice or field. */
export async function changeFrontPageAction(slug: string, change: unknown): Promise<FrontPageResult> {
  try {
    const editor = await editorFor(slug);
    const parsed = changeSchema.safeParse(change);
    if (!parsed.success) return { ok: false, message: "That change could not be read. Nothing was changed." };
    return done(editor, await changeFrontPage(editor, parsed.data));
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}

export async function addVideoAction(slug: string, input: string): Promise<FrontPageResult> {
  try {
    const editor = await editorFor(slug);
    const text = z.string().max(2000).parse(input);
    return done(editor, await addVideo(editor, text), "Video added. It shows under Testimonials until you choose another place.");
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}

export async function addFeedAction(slug: string, input: string): Promise<FrontPageResult> {
  try {
    const editor = await editorFor(slug);
    const text = z.string().max(500).parse(input);
    return done(editor, await addFeed(editor, text), "Feed added.");
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}

async function upload(slug: string, kind: "logo" | "banner", formData: FormData): Promise<FrontPageResult> {
  try {
    const editor = await editorFor(slug);
    const file = formData.get("file");
    if (!(file instanceof File)) return { ok: false, message: "Choose a file to upload." };
    return done(
      editor,
      await uploadPicture(editor, kind, file),
      kind === "logo" ? "Logo uploaded." : "Banner image uploaded.",
    );
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}

export async function uploadLogoAction(slug: string, formData: FormData): Promise<FrontPageResult> {
  return upload(slug, "logo", formData);
}

export async function uploadBannerAction(slug: string, formData: FormData): Promise<FrontPageResult> {
  return upload(slug, "banner", formData);
}

export async function uploadSectionImageAction(slug: string, sectionId: string, formData: FormData): Promise<FrontPageResult> {
  try {
    const editor = await editorFor(slug);
    const parsedId = customSectionIdSchema.safeParse(sectionId);
    if (!parsedId.success) return { ok: false, message: "That section could not be read." };
    const file = formData.get("file");
    if (!(file instanceof File)) return { ok: false, message: "Choose a file to upload." };
    return done(editor, await uploadSectionImage(editor, parsedId.data, file), "Section image uploaded.");
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}

export async function publishFrontPageAction(slug: string): Promise<FrontPageResult> {
  try {
    const editor = await editorFor(slug);
    return done(editor, await publish(editor), "Published. This is now what visitors see.");
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}
