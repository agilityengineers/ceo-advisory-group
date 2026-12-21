"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { assertSuperAdmin, assertSuperAdminSelf, NotAllowedError } from "@/server/auth/guards";
import { currentIdentity } from "@/server/auth/identity";
import { IMPERSONATION_COOKIE, impersonationCookieOptions } from "@/server/auth/impersonation";
import { logError } from "@/server/log";
import { revalidatePath } from "next/cache";
import { changeRole, setFullAccess, TeamError, type TeamContext } from "@/features/team/team";
import { getSiteFeatures } from "@/server/features";
import { findSiteBySlug } from "@/server/tenancy/sites";
import type { SwitchResult } from "@/ui/Switch";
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

/**
 * The super admin's own door into one site's team, for the two changes
 * People offers: a role, and an assistant's Full access. It is built only
 * after the caller is proved to be the super admin, signed in as
 * themselves, and the team functions apply the same rules as Team & access.
 */
async function superAdminTeam(siteSlug: string): Promise<TeamContext & { slug: string }> {
  const viewer = await assertSuperAdmin();
  const site = await findSiteBySlug(z.string().min(1).max(63).parse(siteSlug));
  if (!site) throw new TeamError("That site was not found.");
  const features = await getSiteFeatures(site.id);
  return {
    slug: site.slug,
    site: { id: site.id, name: site.name },
    actor: { userId: viewer.userId, name: viewer.name, isSuperAdmin: true, isChair: true, memberId: null },
    coChairsOn: features.isOn("co_chairs"),
  };
}

function peopleMessage(error: unknown): string {
  if (error instanceof NotAllowedError || error instanceof TeamError) return error.message;
  if (error instanceof z.ZodError) return "That change was not understood. Refresh the page and try again.";
  logError("Changing a person on People failed", error);
  return "Something went wrong and nothing was changed. Try again.";
}

/** Makes a co-chair an assistant, or an assistant a co-chair. */
export async function changeMemberRoleAction(siteSlug: string, memberId: string, role: string): Promise<SwitchResult> {
  try {
    const context = await superAdminTeam(siteSlug);
    await changeRole(context, "member", z.uuid().parse(memberId), z.enum(["co_chair", "assistant"]).parse(role));
    revalidatePath("/admin/people");
    revalidatePath(`/dashboard/${context.slug}`, "layout");
    return { ok: true };
  } catch (error) {
    return { ok: false, message: peopleMessage(error) };
  }
}

/** Switches Full access on or off for one assistant. */
export async function setMemberFullAccessAction(siteSlug: string, memberId: string, enabled: boolean): Promise<SwitchResult> {
  try {
    const context = await superAdminTeam(siteSlug);
    await setFullAccess(context, z.uuid().parse(memberId), enabled === true);
    revalidatePath("/admin/people");
    revalidatePath(`/dashboard/${context.slug}`, "layout");
    return { ok: true };
  } catch (error) {
    return { ok: false, message: peopleMessage(error) };
  }
}
