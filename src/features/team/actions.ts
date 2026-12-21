"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertSiteAccess, NotAllowedError } from "@/server/auth/guards";
import { ROLE_LABEL } from "@/server/auth/permissions";
import type { SwitchResult } from "@/ui/Switch";
import { changeRole, invitePerson, removePerson, setAssistantAccess, setFullAccess, TeamError, type TeamContext } from "./team";
import { logError } from "@/server/log";

/**
 * Team & access actions. Each one proves again that the caller may use
 * this screen on this site, then leaves the finer rules to team.ts.
 */

export type TeamState = { ok: boolean; message?: string };

function friendly(error: unknown): string {
  if (error instanceof NotAllowedError || error instanceof TeamError) return error.message;
  logError("A Team & access action failed", error);
  return "Something went wrong. Nothing was changed. Try again.";
}

async function teamContext(slug: string): Promise<TeamContext> {
  const context = await assertSiteAccess(z.string().min(1).max(63).parse(slug), "site.team");
  return {
    site: { id: context.site.id, name: context.site.name },
    actor: {
      userId: context.viewer.userId,
      name: context.viewer.name,
      isSuperAdmin: context.viewer.isSuperAdmin,
      isChair: context.isChair,
      fullAccess: context.fullAccess,
      memberId: context.memberId,
    },
    coChairsOn: context.features.isOn("co_chairs"),
  };
}

const kindSchema = z.enum(["member", "invitation"]);

function refresh(slug: string) {
  // The sidebar depends on access too, so the whole dashboard is read again.
  revalidatePath(`/dashboard/${slug}`, "layout");
}

export async function invitePersonAction(slug: string, _prev: TeamState, formData: FormData): Promise<TeamState> {
  try {
    const context = await teamContext(slug);
    const invited = await invitePerson(context, {
      email: String(formData.get("email") ?? ""),
      role: String(formData.get("role") ?? ""),
    });
    refresh(slug);
    if (!invited.emailed) {
      // Shown as an error: the invitation is saved, but nobody was told.
      return {
        ok: false,
        message: `${invited.email} was invited, but the email could not be sent. ${invited.emailError ?? ""} Remove the invitation and send it again.`.replace(/\s+/g, " "),
      };
    }
    return { ok: true, message: `An invitation is on its way to ${invited.email} as ${ROLE_LABEL[invited.role].toLowerCase()}.` };
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}

export async function removePersonAction(slug: string, kind: string, id: string): Promise<TeamState> {
  try {
    const context = await teamContext(slug);
    await removePerson(context, kindSchema.parse(kind), id);
    refresh(slug);
    return { ok: true, message: "Removed. They can no longer sign in to this site." };
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}

export async function changeRoleAction(slug: string, kind: string, id: string, role: string): Promise<TeamState> {
  try {
    const context = await teamContext(slug);
    await changeRole(context, kindSchema.parse(kind), id, role);
    refresh(slug);
    return { ok: true, message: "Role changed." };
  } catch (error) {
    refresh(slug);
    return { ok: false, message: friendly(error) };
  }
}

export async function setAccessAction(
  slug: string,
  kind: string,
  id: string,
  capability: string,
  enabled: boolean,
): Promise<SwitchResult> {
  try {
    const context = await teamContext(slug);
    await setAssistantAccess(context, kindSchema.parse(kind), id, z.string().max(40).parse(capability), enabled === true);
    refresh(slug);
    return { ok: true };
  } catch (error) {
    refresh(slug);
    return { ok: false, message: friendly(error) };
  }
}

/** Full access for one assistant: the super admin's alone, checked again in setFullAccess. */
export async function setFullAccessAction(slug: string, id: string, enabled: boolean): Promise<SwitchResult> {
  try {
    const context = await teamContext(slug);
    await setFullAccess(context, id, enabled === true);
    refresh(slug);
    return { ok: true };
  } catch (error) {
    refresh(slug);
    return { ok: false, message: friendly(error) };
  }
}
