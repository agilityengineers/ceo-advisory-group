"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fieldErrors } from "@/features/leads/rules";
import { assertAdvisorAccess } from "@/server/auth/advisor-access";
import { NotAllowedError } from "@/server/auth/guards";
import { UploadError } from "@/server/files";
import type { SwitchResult } from "@/ui/Switch";
import { profileSchema } from "./rules";
import { saveSelf, setOwnContactShown, uploadSelfFile, type VisitorRow } from "./self";
import { AdvisorError, type Uploaded } from "./store";
import { logError } from "@/server/log";

/**
 * What a Trusted Advisor's own screen posts. Each action proves again
 * that the caller is this site's advisor and the page is switched on;
 * the work happens behind the advisor's own door (self.ts).
 */

export type SelfState = { ok: boolean; message?: string; errors?: Record<string, string>; live?: boolean };

const SLUG = z.string().min(1).max(63);

function refused(error: unknown): SelfState {
  if (error instanceof AdvisorError) return { ok: false, message: error.message, errors: error.fields };
  if (error instanceof NotAllowedError || error instanceof UploadError) return { ok: false, message: error.message };
  logError("An advisor's own action failed", error);
  return { ok: false, message: "Something went wrong. Nothing was saved. Try again." };
}

/** "Send for approval" or "Save and publish", as the chair's setting decides. */
export async function saveSelfAction(slug: string, values: unknown): Promise<SelfState> {
  try {
    const access = await assertAdvisorAccess(SLUG.parse(slug));
    const parsed = profileSchema.safeParse(values);
    if (!parsed.success) return { ok: false, message: "Nothing was saved yet. Check the fields marked below.", errors: fieldErrors(parsed.error) };
    const { live } = await saveSelf(access, parsed.data);
    revalidatePath(`/advisor/${access.site.slug}`);
    return {
      ok: true,
      live,
      message: live ? "Saved. Your page shows it now." : "Sent. Your chair will review your changes before they show on your page.",
    };
  } catch (error) {
    return refused(error);
  }
}

/** "Show my contact details on my page". */
export async function setOwnContactAction(slug: string, shown: boolean): Promise<SwitchResult & { rows?: VisitorRow[] }> {
  try {
    const access = await assertAdvisorAccess(SLUG.parse(slug));
    const rows = await setOwnContactShown(access, shown === true);
    revalidatePath(`/advisor/${access.site.slug}`);
    return { ok: true, rows };
  } catch (error) {
    return { ok: false, message: refused(error).message ?? "Not changed." };
  }
}

export async function uploadSelfFileAction(slug: string, formData: FormData): Promise<SelfState & { file?: Uploaded }> {
  try {
    const access = await assertAdvisorAccess(SLUG.parse(slug));
    const kind = z.enum(["photo", "resource"]).parse(formData.get("kind"));
    const file = formData.get("file");
    if (!(file instanceof File)) return { ok: false, message: "Choose a file to upload." };
    return { ok: true, file: await uploadSelfFile(access, kind, file) };
  } catch (error) {
    return refused(error);
  }
}
