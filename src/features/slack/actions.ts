"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertSiteAccess, NotAllowedError, type SiteContext } from "@/server/auth/guards";
import { logError } from "@/server/log";
import type { Kind } from "@/features/leads/rules";
import { isKind } from "./rules";
import { connectSlackWebhook, disconnectSlack, sendSlackTest, setSlackKind, SLACK_SWITCH, SlackAlertsError } from "./store";

/**
 * Slack actions. Connecting, testing and disconnecting are for a chair, a
 * co-chair or the super admin, whatever screens an assistant holds; the
 * boxes under "Also post to Slack" belong to whoever works the board, as
 * the email boxes beside them do. Each refuses while Slack is switched off.
 */

export type SlackResult = { ok: boolean; message: string };
export type SlackKindsResult = SlackResult & { kinds?: Kind[] };

const SOMETHING_WRONG = "Something went wrong. Nothing was changed. Try again.";
const slugSchema = z.string().min(1).max(63);

function friendly(error: unknown): string {
  if (error instanceof NotAllowedError || error instanceof SlackAlertsError) return error.message;
  logError("A Slack action failed", error);
  return SOMETHING_WRONG;
}

async function assertMayManageSlack(slug: string): Promise<SiteContext> {
  const context = await assertSiteAccess(slugSchema.parse(slug), "site.settings");
  if (!context.actsAsChair) throw new NotAllowedError("Only a chair can connect or disconnect a service.");
  if (!context.features.isOn(SLACK_SWITCH)) throw new NotAllowedError("Slack is not switched on for your site.");
  return context;
}

const profilePath = (slug: string) => `/dashboard/${slug}/profile`;

/** "Test and save" for a pasted webhook address: posts the first message, then keeps the address encrypted. */
export async function connectSlackWebhookAction(slug: string, webhookAddress: string): Promise<SlackResult> {
  try {
    const context = await assertMayManageSlack(slug);
    const address = z.string().max(500).parse(webhookAddress);
    await connectSlackWebhook({ siteId: context.site.id, webhookAddress: address, actorUserId: context.viewer.userId });
    revalidatePath(profilePath(context.site.slug), "layout");
    return { ok: true, message: "Slack is connected. A first message was posted in the channel." };
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}

/** "Send a test message". */
export async function sendSlackTestAction(slug: string): Promise<SlackResult> {
  try {
    const context = await assertMayManageSlack(slug);
    const result = await sendSlackTest(context.site.id);
    revalidatePath(profilePath(context.site.slug), "layout");
    return result.ok
      ? { ok: true, message: "The test message was posted. Check the channel in Slack." }
      : { ok: false, message: `The test message was not posted. ${result.reason}` };
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}

export async function disconnectSlackAction(slug: string): Promise<SlackResult> {
  try {
    const context = await assertMayManageSlack(slug);
    await disconnectSlack({ siteId: context.site.id, actorUserId: context.viewer.userId });
    revalidatePath(profilePath(context.site.slug), "layout");
    return { ok: true, message: "Slack is disconnected. Nothing more will be posted." };
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}

/** One box under "Also post to Slack" on Guests & leads. */
export async function setSlackKindAction(slug: string, kind: string, on: boolean): Promise<SlackKindsResult> {
  try {
    const context = await assertSiteAccess(slugSchema.parse(slug), "leads.work");
    if (!context.features.isOn(SLACK_SWITCH)) throw new NotAllowedError("Slack is not switched on for your site.");
    if (!isKind(kind)) throw new NotAllowedError(SOMETHING_WRONG);
    const kinds = await setSlackKind({ siteId: context.site.id, kind, on: on === true, actorUserId: context.viewer.userId });
    return { ok: true, message: "Saved.", kinds };
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}
