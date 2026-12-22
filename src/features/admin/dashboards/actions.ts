"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertSuperAdmin, NotAllowedError } from "@/server/auth/guards";
import { logError } from "@/server/log";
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
  if (error instanceof NotAllowedError) return { ok: false, message: error.message };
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
