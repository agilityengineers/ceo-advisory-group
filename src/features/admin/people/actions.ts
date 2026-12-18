"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { assertSuperAdmin, assertSuperAdminSelf, NotAllowedError } from "@/server/auth/guards";
import { currentIdentity } from "@/server/auth/identity";
import { IMPERSONATION_COOKIE, impersonationCookieOptions } from "@/server/auth/impersonation";
import { logError } from "@/server/log";
import { startViewingAs, stopViewingAs, ViewAsError } from "./store";

/**
 * "View as" on the super admin's People screen. Starting it proves the
 * caller is the super admin before anything else, and the store checks
 * again. The token goes only into the super admin's own cookie, out of
 * reach of scripts: it is never returned, shown or logged.
 */

export type ViewAsState = { ok: boolean; message?: string };

export async function viewAsAction(_prev: ViewAsState, formData: FormData): Promise<ViewAsState> {
  try {
    const viewer = await assertSuperAdmin();
    const userId = z.uuid().parse(formData.get("userId"));
    const identity = await currentIdentity();
    const started = await startViewingAs(viewer, { userId, sessionId: identity?.sessionId ?? null });
    (await cookies()).set(IMPERSONATION_COOKIE, started.token, impersonationCookieOptions(process.env.NODE_ENV === "production"));
  } catch (error) {
    if (error instanceof NotAllowedError || error instanceof ViewAsError) return { ok: false, message: error.message };
    if (error instanceof z.ZodError) return { ok: false, message: "Choose a person first." };
    logError("Starting View as failed", error);
    return { ok: false, message: "Something went wrong and nothing was changed. Try again." };
  }
  // Where that person lands after signing in: their own first screen.
  redirect("/dashboard");
}

/**
 * Ends "View as". The one action that asks who is really signed in: while
 * it lasts, every other check sees the person being viewed as. The cookie
 * is dropped whatever happens, so the bar's button always gets the super
 * admin out. It sends nobody anywhere: the bar then loads People afresh
 * (StopViewingAs.tsx).
 */
export async function stopViewingAsAction(): Promise<void> {
  try {
    const viewer = await assertSuperAdminSelf();
    await stopViewingAs(viewer);
  } catch (error) {
    if (!(error instanceof NotAllowedError)) logError("Stopping View as failed", error);
  }
  (await cookies()).delete(IMPERSONATION_COOKIE);
}
