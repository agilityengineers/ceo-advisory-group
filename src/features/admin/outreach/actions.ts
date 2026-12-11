"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { addOnSchema, AUDIENCES } from "@/features/add-ons/rules";
import { assertSuperAdmin, NotAllowedError } from "@/server/auth/guards";
import { UploadError } from "@/server/files";
import { saveAddOn, setAddOnAudience, setAddOnPromoted } from "./add-ons-admin";
import { STAGE_ORDER, chairSchema, sendSchema } from "./rules";
import {
  addChair,
  importChairs,
  OutreachError,
  previewSend,
  removeChair,
  saveQuestions,
  sendOutreach,
  sendTestToSelf,
  setChairStage,
  unsubscribeChair,
  type ImportReport,
  type SendPreview,
  type SendReport,
} from "./store";

/**
 * Chair outreach actions. Every one starts by proving the caller is the
 * super admin; the page's own check does not cover them.
 */

const PAGE = "/admin/outreach";

export type OutreachResult<T = undefined> = { ok: true; message?: string; data?: T } | { ok: false; message: string; errors?: Record<string, string> };

function refused(error: unknown): { ok: false; message: string; errors?: Record<string, string> } {
  if (error instanceof NotAllowedError) return { ok: false, message: error.message };
  if (error instanceof OutreachError) return { ok: false, message: error.message, errors: error.field ? { [error.field]: error.message } : undefined };
  if (error instanceof z.ZodError) {
    const errors: Record<string, string> = {};
    for (const issue of error.issues) errors[String(issue.path[0] ?? "form")] ??= issue.message;
    return { ok: false, message: error.issues[0]?.message ?? "Check the form and try again.", errors };
  }
  // The message only: an error's details can hold an email address, and those stay out of the log.
  console.error("Chair outreach failed:", error instanceof Error ? error.message : "unknown error");
  return { ok: false, message: "Something went wrong. Nothing was changed. Try again." };
}

const text = (formData: FormData, name: string) => {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
};

export async function addChairAction(formData: FormData): Promise<OutreachResult> {
  try {
    const viewer = await assertSuperAdmin();
    const input = chairSchema.parse({
      name: text(formData, "name"),
      email: text(formData, "email"),
      city: text(formData, "city"),
      state: text(formData, "state"),
    });
    await addChair(viewer, input);
    revalidatePath(PAGE);
    return { ok: true, message: `${input.name} is on your list at Invited.` };
  } catch (error) {
    return refused(error);
  }
}

export async function importChairsAction(formData: FormData): Promise<OutreachResult<ImportReport>> {
  try {
    const viewer = await assertSuperAdmin();
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Choose a CSV file to import." };
    if (!/\.(csv|txt)$/i.test(file.name) && !["text/csv", "text/plain", "application/vnd.ms-excel", ""].includes(file.type)) {
      return { ok: false, message: "That file is not a CSV file. Save the spreadsheet as CSV and try again." };
    }
    if (file.size > 1024 * 1024) return { ok: false, message: "That file is larger than 1 MB. Split the list and import each part." };
    const report = await importChairs(viewer, { size: file.size, text: await file.text() });
    revalidatePath(PAGE);
    return { ok: true, data: report };
  } catch (error) {
    return refused(error);
  }
}

const chairId = z.uuid();

export async function setStageAction(id: string, stage: string): Promise<OutreachResult> {
  try {
    const viewer = await assertSuperAdmin();
    const parsed = z.object({ id: chairId, stage: z.enum(STAGE_ORDER as ["invited", "joined", "feedback"]) }).parse({ id, stage });
    await setChairStage(viewer, parsed.id, parsed.stage);
    revalidatePath(PAGE);
    return { ok: true };
  } catch (error) {
    return refused(error);
  }
}

export async function unsubscribeChairAction(id: string): Promise<OutreachResult> {
  try {
    const viewer = await assertSuperAdmin();
    await unsubscribeChair(viewer, chairId.parse(id));
    revalidatePath(PAGE);
    return { ok: true };
  } catch (error) {
    return refused(error);
  }
}

export async function removeChairAction(id: string): Promise<OutreachResult> {
  try {
    const viewer = await assertSuperAdmin();
    await removeChair(viewer, chairId.parse(id));
    revalidatePath(PAGE);
    return { ok: true };
  } catch (error) {
    return refused(error);
  }
}

export async function saveQuestionsAction(questions: string[]): Promise<OutreachResult<string[]>> {
  try {
    const viewer = await assertSuperAdmin();
    const saved = await saveQuestions(viewer, z.array(z.string().max(1000)).max(50).parse(questions));
    revalidatePath(PAGE);
    return { ok: true, message: "Questions saved.", data: saved };
  } catch (error) {
    return refused(error);
  }
}

export async function previewSendAction(input: unknown): Promise<OutreachResult<SendPreview>> {
  try {
    const viewer = await assertSuperAdmin();
    return { ok: true, data: await previewSend(viewer, sendSchema.parse(input)) };
  } catch (error) {
    return refused(error);
  }
}

export async function sendOutreachAction(input: unknown): Promise<OutreachResult<SendReport>> {
  try {
    const viewer = await assertSuperAdmin();
    const report = await sendOutreach(viewer, sendSchema.parse(input));
    revalidatePath(PAGE);
    return { ok: true, data: report };
  } catch (error) {
    return refused(error);
  }
}

export async function sendTestAction(input: unknown): Promise<OutreachResult> {
  try {
    const viewer = await assertSuperAdmin();
    const sent = await sendTestToSelf(viewer, sendSchema.parse(input));
    return sent ? { ok: true, message: `A test copy is on its way to ${viewer.email}.` } : { ok: false, message: "The test copy could not be sent. Check the platform's SendGrid key." };
  } catch (error) {
    return refused(error);
  }
}

// ---------------------------------------------------------------- add-ons

const addOnId = z.uuid();

export async function switchAddOnAction(id: string, promoted: boolean): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const viewer = await assertSuperAdmin();
    const parsed = z.object({ id: addOnId, promoted: z.boolean() }).parse({ id, promoted });
    await setAddOnPromoted(viewer, parsed.id, parsed.promoted);
    revalidatePath(PAGE);
    return { ok: true };
  } catch (error) {
    revalidatePath(PAGE);
    return refused(error);
  }
}

export async function setAddOnAudienceAction(id: string, audience: string): Promise<OutreachResult> {
  try {
    const viewer = await assertSuperAdmin();
    const parsed = z.object({ id: addOnId, audience: z.enum(AUDIENCES) }).parse({ id, audience });
    await setAddOnAudience(viewer, parsed.id, parsed.audience);
    revalidatePath(PAGE);
    return { ok: true, message: "Saved." };
  } catch (error) {
    return refused(error);
  }
}

/** Add an add-on, or save an edit to one. */
export async function saveAddOnAction(formData: FormData): Promise<OutreachResult> {
  try {
    const viewer = await assertSuperAdmin();
    const id = text(formData, "id");
    const input = addOnSchema.parse({ name: text(formData, "name"), description: text(formData, "description"), link: text(formData, "link") });
    const file = (name: string) => {
      const value = formData.get(name);
      return value instanceof File && value.size > 0 ? value : null;
    };
    await saveAddOn(viewer, id ? addOnId.parse(id) : null, input, {
      logo: file("logo"),
      picture: file("picture"),
      removeLogo: text(formData, "removeLogo") === "yes",
      removePicture: text(formData, "removePicture") === "yes",
    });
    revalidatePath(PAGE);
    return { ok: true, message: id ? `Saved ${input.name}.` : `${input.name} is on every chair's Add-ons page.` };
  } catch (error) {
    if (error instanceof UploadError) return { ok: false, message: error.message };
    return refused(error);
  }
}
