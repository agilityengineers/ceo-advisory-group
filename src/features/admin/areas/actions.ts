"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertSuperAdmin, NotAllowedError } from "@/server/auth/guards";
import { FeatureSwitchError } from "@/server/features";
import { logError } from "@/server/log";
import { AreaError, createArea, removeArea, saveArea, setAreaLinks } from "./store";

/** Super admin, Areas. Each action proves the caller is the super admin before it does anything. */

const PAGE = "/admin/areas";
export type AreaResult = { ok: boolean; message: string; errors?: Record<string, string> };

function failed(error: unknown): AreaResult {
  if (error instanceof AreaError) return { ok: false, message: error.message, errors: error.errors };
  if (error instanceof NotAllowedError || error instanceof FeatureSwitchError) return { ok: false, message: error.message };
  if (error instanceof z.ZodError) return { ok: false, message: "Something on the screen is out of date. Refresh the page and try again." };
  logError("An Areas action failed", error);
  return { ok: false, message: "Something went wrong. Nothing was changed. Try again." };
}

/** "Add an area". */
export async function createAreaAction(state: string, city: string, type: string): Promise<AreaResult> {
  try {
    const viewer = await assertSuperAdmin();
    const made = await createArea(viewer, { state, city, type });
    revalidatePath(PAGE);
    return { ok: true, message: `Added. Put chairs on ${made.title}, then publish it.` };
  } catch (error) {
    return failed(error);
  }
}

/** "Save" on one area. */
export async function saveAreaAction(id: string, input: { title: string; intro: string; memberIds: string[]; published: boolean }): Promise<AreaResult> {
  try {
    const viewer = await assertSuperAdmin();
    await saveArea(viewer, z.uuid().parse(id), input);
    revalidatePath(PAGE);
    return { ok: true, message: input.published ? "Saved. Visitors see it now." : "Saved. It is not published, so visitors do not see it." };
  } catch (error) {
    return failed(error);
  }
}

/** "Delete this page". */
export async function removeAreaAction(id: string): Promise<AreaResult> {
  try {
    const viewer = await assertSuperAdmin();
    await removeArea(viewer, z.uuid().parse(id));
    revalidatePath(PAGE);
    return { ok: true, message: "Deleted. Its address is not found now." };
  } catch (error) {
    return failed(error);
  }
}

/** The switch for the links on the general site's front page. */
export async function setAreaLinksAction(on: boolean): Promise<AreaResult> {
  try {
    const viewer = await assertSuperAdmin();
    await setAreaLinks(viewer, z.boolean().parse(on));
    revalidatePath(PAGE);
    return { ok: true, message: on ? "On. The main site's front page links to your published area pages." : "Off. The main site's front page links to no area page." };
  } catch (error) {
    return failed(error);
  }
}
