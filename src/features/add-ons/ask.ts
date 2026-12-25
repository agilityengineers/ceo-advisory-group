import "server-only";
import { PLATFORM } from "@/features/platform/identity";
import { todayIn } from "@/features/time/zones";
import { findShownAddOn, forgetAddOnAsk, recordAddOnAsk } from "@/server/add-ons";
import { recordAudit } from "@/server/audit";
import type { SiteContext } from "@/server/auth/guards";
import { ROLE_LABEL } from "@/server/auth/permissions";
import { superAdminEmails } from "@/server/env";
import { sendEmail } from "@/server/services/email";
import { primaryAddress } from "@/server/tenancy/sites";

/**
 * "Ask about this" on a chair's Add-ons page. The super admin is emailed
 * the asker's name and email, the site and the add-on, from the
 * platform's no-reply address with replies going to the asker. Each ask
 * is in the audit log. One ask per add-on, per site, per day.
 */

export type AskResult = { ok: boolean; message: string };

export const ASK_SENT = `Sent. ${PLATFORM.team} will be in touch by email.`;
export const ASK_ALREADY = "You already asked about this today. The team will be in touch by email.";
export const ASK_UNAVAILABLE = "That add-on is not available right now.";
export const ASK_FAILED = "Your question could not be sent. Try again in a few minutes.";

export async function askAboutAddOn(context: SiteContext, addOnId: string, now: Date = new Date()): Promise<AskResult> {
  const { site, viewer } = context;
  const addOn = await findShownAddOn(site.id, addOnId);
  if (!addOn) return { ok: false, message: ASK_UNAVAILABLE };

  const day = todayIn(site.timeZone, now);
  const recorded = await recordAddOnAsk({ addOnId: addOn.id, siteId: site.id, userId: viewer.userId, day });
  if (!recorded) return { ok: true, message: ASK_ALREADY };

  const to = superAdminEmails();
  const address = await primaryAddress(site);
  const role = context.actingAsSuperAdmin ? "Super admin" : ROLE_LABEL[context.role];
  const lines = [
    `${viewer.name} asked about ${addOn.name} on their site's Add-ons page.`,
    "",
    `Name: ${viewer.name}`,
    `Email: ${viewer.email}`,
    `Role: ${role}`,
    ...(context.role === "assistant" && !context.actingAsSuperAdmin ? ["They are an assistant on this site, not its chair."] : []),
    `Site: ${site.name}`,
    `Address: ${address}`,
    `Add-on: ${addOn.name}, ${addOn.link}`,
    "",
    `Reply to this email to answer ${viewer.name} directly.`,
  ];

  let delivered = 0;
  for (const recipient of to) {
    const result = await sendEmail({
      siteId: site.id,
      kind: "addon_question",
      to: recipient,
      sender: "noreply",
      replyTo: viewer.email,
      subject: `${viewer.name} asked about ${addOn.name}`,
      text: lines.join("\n"),
    });
    if (result.status !== "failed") delivered += 1;
  }
  if (delivered === 0) {
    // Nobody heard the question, so it does not count as today's ask.
    await forgetAddOnAsk({ addOnId: addOn.id, siteId: site.id, day });
    return { ok: false, message: ASK_FAILED };
  }

  await recordAudit({
    siteId: site.id,
    actorUserId: viewer.userId,
    action: "addon.asked",
    targetType: "add_on",
    targetId: addOn.id,
    metadata: { addOn: addOn.name, role: context.actingAsSuperAdmin ? "super_admin" : context.role },
  });
  return { ok: true, message: ASK_SENT };
}
