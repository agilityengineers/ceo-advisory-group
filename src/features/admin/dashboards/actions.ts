"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertSuperAdmin, NotAllowedError } from "@/server/auth/guards";
import { BACKGROUNDS, landingChangeSchema, type LandingChange, type SearchWording, type TopWording } from "@/features/dashboard-landing/settings";
import type { FormChange } from "@/features/dashboard-landing/invitation";
import type { RequestChange } from "@/features/dashboard-landing/request-rules";
import { UploadError } from "@/server/files";
import { logError } from "@/server/log";
import { changeLanding, publishLanding, replacePicture, saveSearch, saveTop, switchDashboard, switchListing, uploadSharePicture } from "./landing";
import { changeInvitation } from "./invitation";
import { changeRequests } from "./requests";
import type { DashboardInput } from "./rules";
import { addAddress, checkAddress, createDashboard, DashboardError, makeMainAddress, removeAddress, saveDashboard } from "./store";

/**
 * Dashboards actions. Every one starts by proving the caller is the super
 * admin; the page's own check does not cover them.
 */

export type DashboardResult = {
  ok: boolean;
  message: string;
  errors?: Record<string, string>;
  /** The new dashboard's place in the super admin's addresses. */
  key?: string;
};

function refused(error: unknown): DashboardResult {
  if (error instanceof NotAllowedError || error instanceof UploadError) return { ok: false, message: error.message };
  if (error instanceof DashboardError) return { ok: false, message: error.message, errors: error.field ? { [error.field]: error.message } : undefined };
  if (error instanceof z.ZodError) {
    const errors: Record<string, string> = {};
    for (const issue of error.issues) errors[String(issue.path[0] ?? "form")] ??= issue.message;
    return { ok: false, message: error.issues[0]?.message ?? "Check the form and try again.", errors };
  }
  logError("A Dashboards action failed", error);
  return { ok: false, message: "Something went wrong. Nothing was changed. Try again." };
}

const done = (message: string, more: Partial<DashboardResult> = {}): DashboardResult => {
  revalidatePath("/admin/dashboards", "layout");
  return { ok: true, message, ...more };
};

const ids = z.object({ dashboardId: z.uuid(), addressId: z.uuid() });

export async function createDashboardAction(input: DashboardInput): Promise<DashboardResult> {
  try {
    const viewer = await assertSuperAdmin();
    return done("The dashboard was added.", { key: await createDashboard(viewer, input) });
  } catch (error) {
    return refused(error);
  }
}

export async function saveDashboardAction(dashboardId: string, input: DashboardInput): Promise<DashboardResult> {
  try {
    const viewer = await assertSuperAdmin();
    await saveDashboard(viewer, z.uuid().parse(dashboardId), input);
    return done("Saved.");
  } catch (error) {
    return refused(error);
  }
}

export async function addAddressAction(dashboardId: string, typed: string): Promise<DashboardResult> {
  try {
    const viewer = await assertSuperAdmin();
    const hostname = await addAddress(viewer, z.uuid().parse(dashboardId), z.string().max(300, "That address is too long.").parse(typed));
    return done(`${hostname} was added. Choose Show records to connect it.`);
  } catch (error) {
    return refused(error);
  }
}

export async function checkAddressAction(dashboardId: string, addressId: string): Promise<DashboardResult> {
  try {
    const viewer = await assertSuperAdmin();
    const input = ids.parse({ dashboardId, addressId });
    const view = await checkAddress(viewer, input.dashboardId, input.addressId);
    return done(view.status === "connected" ? `${view.hostname} is connected.` : `${view.hostname} is not connected yet. Add the records below, then check again.`);
  } catch (error) {
    return refused(error);
  }
}

export async function makeMainAddressAction(dashboardId: string, addressId: string): Promise<DashboardResult> {
  try {
    const viewer = await assertSuperAdmin();
    const input = ids.parse({ dashboardId, addressId });
    return done(`${await makeMainAddress(viewer, input.dashboardId, input.addressId)} is now the main address.`);
  } catch (error) {
    return refused(error);
  }
}

export async function removeAddressAction(dashboardId: string, addressId: string): Promise<DashboardResult> {
  try {
    const viewer = await assertSuperAdmin();
    const input = ids.parse({ dashboardId, addressId });
    return done(`${await removeAddress(viewer, input.dashboardId, input.addressId)} was removed.`);
  } catch (error) {
    return refused(error);
  }
}

// ---------------------------------------------------------- the landing page

export async function changeLandingAction(dashboardId: string, change: LandingChange): Promise<DashboardResult> {
  try {
    const viewer = await assertSuperAdmin();
    await changeLanding(viewer, z.uuid().parse(dashboardId), landingChangeSchema.parse(change));
    return done("Saved to the draft.");
  } catch (error) {
    return refused(error);
  }
}

export async function saveTopAction(dashboardId: string, top: TopWording): Promise<DashboardResult> {
  try {
    const viewer = await assertSuperAdmin();
    await saveTop(viewer, z.uuid().parse(dashboardId), top);
    return done("Wording saved to the draft.");
  } catch (error) {
    return refused(error);
  }
}

export async function replacePictureAction(dashboardId: string, background: string, formData: FormData): Promise<DashboardResult> {
  try {
    const viewer = await assertSuperAdmin();
    const file = formData.get("file");
    if (!(file instanceof File)) return { ok: false, message: "Choose a file to upload." };
    await replacePicture(viewer, z.uuid().parse(dashboardId), z.enum(BACKGROUNDS).parse(background), file);
    return done("Picture replaced in the draft.");
  } catch (error) {
    return refused(error);
  }
}

export async function saveSearchAction(dashboardId: string, search: SearchWording): Promise<DashboardResult> {
  try {
    const viewer = await assertSuperAdmin();
    await saveSearch(viewer, z.uuid().parse(dashboardId), search);
    return done("Wording saved to the draft.");
  } catch (error) {
    return refused(error);
  }
}

export async function uploadSharePictureAction(dashboardId: string, formData: FormData): Promise<DashboardResult> {
  try {
    const viewer = await assertSuperAdmin();
    const file = formData.get("file");
    if (!(file instanceof File)) return { ok: false, message: "Choose a file to upload." };
    await uploadSharePicture(viewer, z.uuid().parse(dashboardId), file);
    return done("Picture added to the draft.");
  } catch (error) {
    return refused(error);
  }
}

export async function switchListingAction(dashboardId: string, on: boolean): Promise<DashboardResult> {
  try {
    const viewer = await assertSuperAdmin();
    await switchListing(viewer, z.uuid().parse(dashboardId), z.boolean().parse(on));
    return done(on ? "Search engines may list the page." : "Search engines are asked not to list the page.");
  } catch (error) {
    return refused(error);
  }
}

export async function publishLandingAction(dashboardId: string): Promise<DashboardResult> {
  try {
    const viewer = await assertSuperAdmin();
    const { on } = await publishLanding(viewer, z.uuid().parse(dashboardId));
    return done(on ? "Published. This is now what visitors see." : "Published. Visitors see it once you switch the dashboard on, under Name and addresses.");
  } catch (error) {
    return refused(error);
  }
}

export async function switchDashboardAction(dashboardId: string, on: boolean): Promise<DashboardResult> {
  try {
    const viewer = await assertSuperAdmin();
    await switchDashboard(viewer, z.uuid().parse(dashboardId), z.boolean().parse(on));
    return done(on ? "The dashboard is on." : "The dashboard is off.");
  } catch (error) {
    return refused(error);
  }
}

// ------------------------------------------------------ the invitation form

/** Any one change on the Invitation form tab. There is no draft: the form asks it from then on. */
export async function changeInvitationAction(dashboardId: string, change: FormChange): Promise<DashboardResult> {
  try {
    const viewer = await assertSuperAdmin();
    await changeInvitation(viewer, z.uuid().parse(dashboardId), change);
    return done("Saved. The form asks it this way from now on.");
  } catch (error) {
    return refused(error);
  }
}

// ------------------------------------------------------ requests

/** Any one change on the Requests tab, sending an invitation included. */
export async function changeRequestsAction(dashboardId: string, change: RequestChange): Promise<DashboardResult> {
  try {
    const viewer = await assertSuperAdmin();
    return done(await changeRequests(viewer, z.uuid().parse(dashboardId), change));
  } catch (error) {
    return refused(error);
  }
}
