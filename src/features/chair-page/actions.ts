"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertSiteAccess, NotAllowedError, type SiteContext } from "@/server/auth/guards";
import { UploadError } from "@/server/files";
import { chairPageSchema } from "./rules";
import { ChairPageError, saveChairPage } from "./store";
import { logError } from "@/server/log";

/**
 * The Chair page screen has one action: Save. It proves again, on the
 * server, that the caller may edit this site's chair pages and that the
 * feature is on. There is no draft: a clean save is live at once.
 */

export type ChairPageState = {
  ok: boolean;
  message?: string;
  errors?: Record<string, string>;
  /**
   * Changes on every clean save, so the screen starts again from what was
   * stored. Left alone when something was refused, so nothing typed is lost.
   */
  savedAt?: number;
};

const SOMETHING_WRONG = "Something went wrong. Nothing was changed. Try again.";

export async function saveChairPageAction(
  slug: string,
  previous: ChairPageState,
  formData: FormData,
): Promise<ChairPageState> {
  const refused = (message: string, errors?: Record<string, string>): ChairPageState => ({
    ok: false,
    message,
    errors,
    savedAt: previous.savedAt,
  });

  let context: SiteContext;
  try {
    context = await assertSiteAccess(z.string().min(1).max(63).parse(slug), "chair_page.edit");
  } catch (error) {
    if (error instanceof NotAllowedError) return refused(error.message);
    return refused(SOMETHING_WRONG);
  }

  let raw: unknown;
  try {
    const data = formData.get("data");
    raw = JSON.parse(typeof data === "string" ? data : "");
  } catch {
    return refused(SOMETHING_WRONG);
  }
  const parsed = chairPageSchema.safeParse(raw);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      // A problem inside one group or one experience line is marked on that row.
      const [field, index] = issue.path;
      const key = typeof index === "number" ? `${String(field)}.${index}` : String(field);
      errors[key] ??= issue.message;
    }
    return refused("Nothing was saved yet. Check the fields marked below.", errors);
  }

  const photo = formData.get("photo");
  const aboutPicture = formData.get("aboutPicture");
  try {
    await saveChairPage({
      siteId: context.site.id,
      values: parsed.data,
      photo: photo instanceof File ? photo : null,
      aboutPicture: aboutPicture instanceof File ? aboutPicture : null,
      actorUserId: context.viewer.userId,
      coChairsOn: context.features.isOn("co_chairs"),
    });
  } catch (error) {
    if (error instanceof ChairPageError) return refused(error.message, error.errors);
    if (error instanceof UploadError) return refused("Nothing was saved yet. Check the photo.", { photo: error.message });
    logError("A Chair page action failed", error);
    return refused(SOMETHING_WRONG);
  }

  // The name in the sidebar and the chair choice may have changed.
  revalidatePath(`/dashboard/${context.site.slug}`, "layout");
  const { mode, vistageUrl } = parsed.data;
  return {
    ok: true,
    savedAt: Date.now(),
    message:
      mode === "own"
        ? "Saved. Your chair page is live."
        : vistageUrl
          ? "Saved. Your site now sends people to your Vistage page."
          : "Saved. Add the link to your Vistage page so your site can send people to it.",
  };
}
