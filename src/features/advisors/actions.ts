"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { allowPublicForm, TOO_MANY, visitorAddress } from "@/features/leads/protect";
import { fieldErrors, line } from "@/features/leads/rules";
import { recordAudit } from "@/server/audit";
import { assertSiteAccess, assertSiteContext, NotAllowedError, type SiteContext } from "@/server/auth/guards";
import { UploadError } from "@/server/files";
import { revokeSignUpTicket } from "@/server/invitations";
import type { SwitchResult } from "@/ui/Switch";
import { tellAdvisorDecision } from "./decisions";
import { inviteAdvisor } from "./invite";
import { pageChangeSchema, profileSchema, type PageDoc } from "./rules";
import {
  AdvisorError,
  approveChanges,
  changePage,
  discardChanges,
  newMembersKey,
  publishPage,
  removeAdvisor,
  requestVerification,
  savePageGroupName,
  choosePageGroupFor,
  saveAdvisorByChair,
  setAdvisorMembersOnly,
  setContactShown,
  setRule,
  uploadAdvisorFileByChair,
  type Uploaded,
} from "./store";
import { logError } from "@/server/log";

/**
 * The chair's Trusted Advisors actions. Each one proves again that the
 * caller may use this screen on this site and that the page is switched
 * on; only "Ask to be verified" works before that.
 */

export type AdvisorsState = { ok: boolean; message?: string; errors?: Record<string, string> };

const SLUG = z.string().min(1).max(63);
const ID = z.uuid();

function refused(error: unknown): AdvisorsState {
  if (error instanceof AdvisorError) return { ok: false, message: error.message, errors: error.fields };
  if (error instanceof NotAllowedError || error instanceof UploadError) return { ok: false, message: error.message };
  if (error instanceof z.ZodError) return { ok: false, message: "Nothing was changed. Check the fields marked below.", errors: fieldErrors(error) };
  logError("A Trusted Advisors action failed", error);
  return { ok: false, message: "Something went wrong. Nothing was changed. Try again." };
}

async function manager(slug: string): Promise<SiteContext> {
  return assertSiteAccess(SLUG.parse(slug), "advisors.manage");
}

function refresh(context: SiteContext) {
  revalidatePath(`/dashboard/${context.site.slug}/trusted-advisors`, "layout");
}

/**
 * "Ask to be verified". Emails the super admin, as the platform's own
 * message, with the group's Vistage name or number to check.
 */
export async function askVerifiedAction(slug: string, internalName: string): Promise<AdvisorsState> {
  try {
    const context = await assertSiteContext(SLUG.parse(slug));
    if (!context.holds("advisors.manage")) throw new NotAllowedError();
    if (context.features.taVerified) return { ok: false, message: "Your Trusted Advisor group is already verified." };
    const parsed = line(120)
      .pipe(z.string().min(1, "Enter your Trusted Advisor group's Vistage name or number."))
      .safeParse(internalName);
    if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message, errors: { internalName: parsed.error.issues[0].message } };
    // Each ask emails the platform admin, so one address may ask only so often.
    if (!(await allowPublicForm({ siteId: context.site.id, form: "ta_verify", address: visitorAddress(await headers()) }))) return { ok: false, message: TOO_MANY };
    await requestVerification({ site: context.site, viewer: context.viewer, internalName: parsed.data });
    refresh(context);
    return { ok: true, message: "Sent. The platform admin will confirm your group with Vistage, then the page opens here." };
  } catch (error) {
    return refused(error);
  }
}

/** "Group name visitors see": the page's group's public name, live at once like the group itself. */
export async function saveGroupNameAction(slug: string, publicName: string): Promise<AdvisorsState> {
  try {
    const context = await manager(slug);
    await savePageGroupName({ siteId: context.site.id, publicName: line(120).parse(publicName), actorUserId: context.viewer.userId });
    refresh(context);
    return { ok: true };
  } catch (error) {
    return refused(error);
  }
}

/** "Which group this page is for", when the site has more than one Trusted Advisor group. */
export async function choosePageGroupAction(slug: string, groupId: string): Promise<AdvisorsState> {
  try {
    const context = await manager(slug);
    await choosePageGroupFor({ siteId: context.site.id, groupId: ID.parse(groupId), actorUserId: context.viewer.userId });
    refresh(context);
    return { ok: true };
  } catch (error) {
    return refused(error);
  }
}

/** One control on the screen, saved into the draft. */
export async function changePageAction(slug: string, change: unknown): Promise<AdvisorsState & { draft?: PageDoc }> {
  try {
    const context = await manager(slug);
    const draft = await changePage({ siteId: context.site.id, change: pageChangeSchema.parse(change), actorUserId: context.viewer.userId });
    refresh(context);
    return { ok: true, draft };
  } catch (error) {
    return refused(error);
  }
}

export async function publishPageAction(slug: string): Promise<AdvisorsState> {
  try {
    const context = await manager(slug);
    await publishPage({ siteId: context.site.id, actorUserId: context.viewer.userId });
    refresh(context);
    return { ok: true, message: "Published. Visitors see the page as it is now." };
  } catch (error) {
    return refused(error);
  }
}

export async function setRuleAction(slug: string, rule: string, on: boolean): Promise<SwitchResult> {
  try {
    const context = await manager(slug);
    await setRule({ siteId: context.site.id, rule: z.enum(["advisorsChoose", "reviewChanges"]).parse(rule), on: on === true, actorUserId: context.viewer.userId });
    refresh(context);
    return { ok: true };
  } catch (error) {
    return { ok: false, message: refused(error).message ?? "Not changed." };
  }
}

export async function newMembersKeyAction(slug: string): Promise<AdvisorsState & { key?: string }> {
  try {
    const context = await manager(slug);
    const key = await newMembersKey({ siteId: context.site.id, actorUserId: context.viewer.userId });
    refresh(context);
    return { ok: true, key, message: "A new private link is ready. The old one no longer opens the page." };
  } catch (error) {
    return refused(error);
  }
}

export async function inviteAdvisorAction(slug: string, values: { name: string; email: string; profession: string }): Promise<AdvisorsState> {
  try {
    const context = await manager(slug);
    const input = z.object({ name: z.string().max(400), email: z.string().max(400), profession: z.string().max(200) }).parse(values);
    const invited = await inviteAdvisor({ site: context.site, actor: { userId: context.viewer.userId, name: context.viewer.name }, values: input });
    refresh(context);
    if (!invited.emailed) {
      // Shown as an error: they are added, but nobody was told.
      return {
        ok: false,
        message: `${invited.name} was added, but the email could not be sent. ${invited.emailError ?? ""} Remove them and invite them again.`.replace(/\s+/g, " "),
      };
    }
    return { ok: true, message: `An invitation is on its way to ${invited.email}.` };
  } catch (error) {
    return refused(error);
  }
}

export async function setContactShownAction(slug: string, id: string, shown: boolean): Promise<SwitchResult> {
  try {
    const context = await manager(slug);
    await setContactShown({ siteId: context.site.id, id: ID.parse(id), shown: shown === true, actorUserId: context.viewer.userId });
    refresh(context);
    return { ok: true };
  } catch (error) {
    return { ok: false, message: refused(error).message ?? "Not changed." };
  }
}

export async function setAdvisorMembersOnlyAction(slug: string, id: string, membersOnly: boolean): Promise<AdvisorsState> {
  try {
    const context = await manager(slug);
    await setAdvisorMembersOnly({ siteId: context.site.id, id: ID.parse(id), membersOnly: membersOnly === true, actorUserId: context.viewer.userId });
    refresh(context);
    return { ok: true };
  } catch (error) {
    return refused(error);
  }
}

/** Removes an advisor: their page comes down and their sign-in to this site ends. */
export async function removeAdvisorAction(slug: string, id: string): Promise<AdvisorsState> {
  try {
    const context = await manager(slug);
    const { clerkInvitationId } = await removeAdvisor({ siteId: context.site.id, id: ID.parse(id), actorUserId: context.viewer.userId });
    await revokeSignUpTicket(clerkInvitationId);
    refresh(context);
    return { ok: true, message: "Removed. Their page is down and they can no longer sign in." };
  } catch (error) {
    return refused(error);
  }
}

/** The chair's Save on one advisor's page: live at once. */
export async function saveAdvisorAction(slug: string, id: string, values: unknown): Promise<AdvisorsState> {
  try {
    const context = await manager(slug);
    const parsed = profileSchema.safeParse(values);
    if (!parsed.success) return { ok: false, message: "Nothing was saved yet. Check the fields marked below.", errors: fieldErrors(parsed.error) };
    await saveAdvisorByChair({ siteId: context.site.id, id: ID.parse(id), values: parsed.data, actorUserId: context.viewer.userId });
    refresh(context);
    return { ok: true, message: "Saved. Their page shows it now." };
  } catch (error) {
    return refused(error);
  }
}

export async function approveChangesAction(slug: string, id: string): Promise<AdvisorsState> {
  try {
    const context = await manager(slug);
    await approveChanges({ siteId: context.site.id, id: ID.parse(id), actorUserId: context.viewer.userId });
    await tellAdvisorDecision(context.site, ID.parse(id), "approved");
    refresh(context);
    return { ok: true, message: "Approved. Their page shows the changes now." };
  } catch (error) {
    return refused(error);
  }
}

export async function discardChangesAction(slug: string, id: string): Promise<AdvisorsState> {
  try {
    const context = await manager(slug);
    await discardChanges({ siteId: context.site.id, id: ID.parse(id), actorUserId: context.viewer.userId });
    await tellAdvisorDecision(context.site, ID.parse(id), "discarded");
    refresh(context);
    return { ok: true, message: "Discarded. Their page stays as it was." };
  } catch (error) {
    return refused(error);
  }
}

export async function uploadAdvisorFileAction(slug: string, formData: FormData): Promise<AdvisorsState & { file?: Uploaded }> {
  try {
    const context = await manager(slug);
    const kind = z.enum(["photo", "resource"]).parse(formData.get("kind"));
    const file = formData.get("file");
    if (!(file instanceof File)) return { ok: false, message: "Choose a file to upload." };
    const saved = await uploadAdvisorFileByChair({ siteId: context.site.id, kind, file, actorUserId: context.viewer.userId });
    await recordAudit({ siteId: context.site.id, actorUserId: context.viewer.userId, action: "advisor.file_uploaded", targetType: "file", targetId: saved.fileId, metadata: { kind } });
    return { ok: true, file: saved };
  } catch (error) {
    return refused(error);
  }
}
