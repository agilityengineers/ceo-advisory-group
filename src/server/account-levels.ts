import "server-only";
import { PLATFORM } from "@/features/platform/identity";
import { and, eq, gte } from "drizzle-orm";
import { isAccountLevel, LEVEL_LABEL, levelAllows, type AccountLevel, type Allowance } from "@/features/access/levels";
import { recordAudit } from "@/server/audit";
import type { SiteContext } from "@/server/auth/guards";
import { ROLE_LABEL } from "@/server/auth/permissions";
import { platformDb, schema } from "@/server/db/client";
import { superAdminEmails } from "@/server/env";
import { forgetFreePages, settleFreeAddress } from "@/server/free-pages";
import { sendEmail } from "@/server/services/email";
import { forgetSiteCache, primaryAddress } from "@/server/tenancy/sites";

/**
 * A chair site's account level: who changes it, and what a free chair can
 * ask. What a level allows is said in src/features/access/levels.ts.
 *
 * `setAccountLevel` is the one door a level changes through. Today only
 * the super admin opens it, by hand. A payment service would open the
 * same door, as `how: "payment"`, and nothing else would need to change.
 */

export class AccountLevelError extends Error {}

/** How a level came to change. */
export type LevelChange = "by_hand" | "payment";

export async function setAccountLevel(input: {
  siteId: string;
  level: AccountLevel;
  /** The super admin who chose it. Null when a payment did. */
  actorUserId: string | null;
  how: LevelChange;
}): Promise<{ from: AccountLevel; to: AccountLevel }> {
  if (!isAccountLevel(input.level)) throw new AccountLevelError("Choose Free, Paid or Complimentary.");
  // Complimentary is the super admin's to give: no payment grants it.
  if (input.how === "payment" && input.level === "complimentary") throw new AccountLevelError("Only the super admin gives a complimentary account.");
  const changed = await platformDb().transaction(async (tx) => {
    const [site] = await tx.select().from(schema.sites).where(eq(schema.sites.id, input.siteId)).for("update");
    if (!site) throw new AccountLevelError("That site no longer exists.");
    if (site.kind !== "chair") throw new AccountLevelError("The platform's own site has no account level.");
    if (site.accountLevel === input.level) return { from: site.accountLevel, to: input.level };
    // A payment never takes away what the super admin gave.
    if (input.how === "payment" && site.accountLevel === "complimentary") return { from: site.accountLevel, to: site.accountLevel };
    // Who set it is kept, so a payment that ends only takes away a level a payment gave.
    await tx
      .update(schema.sites)
      .set({ accountLevel: input.level, accountLevelBy: input.how === "payment" ? "payment" : "hand", updatedAt: new Date() })
      .where(eq(schema.sites.id, site.id));
    await recordAudit(
      { siteId: site.id, actorUserId: input.actorUserId, action: "site.level_changed", targetType: "site", targetId: site.id, metadata: { from: site.accountLevel, to: input.level, how: input.how } },
      tx,
    );
    return { from: site.accountLevel, to: input.level };
  });
  // The level decides what every address of the site answers with.
  forgetSiteCache();
  // A free account's page takes its place on the main domain, or leaves it.
  await settleFreeAddress(input.siteId);
  forgetFreePages();
  return changed;
}

/** Throws, in words for the chair, when the site's account does not have this. */
export async function assertAccountAllows(siteId: string, allowance: Allowance, message: string): Promise<void> {
  const [site] = await platformDb().select({ level: schema.sites.accountLevel }).from(schema.sites).where(eq(schema.sites.id, siteId)).limit(1);
  if (!site || !levelAllows(site.level, allowance)) throw new AccountLevelError(message);
}

export type UpgradeAsk = { ok: boolean; message: string };

export const UPGRADE_SENT = `Sent. ${PLATFORM.team} will be in touch by email.`;
export const UPGRADE_ALREADY = "You already asked today. The team will be in touch by email.";
export const UPGRADE_FAILED = "Your question could not be sent. Try again in a few minutes.";
export const UPGRADE_NOT_NEEDED = "Your account already has everything.";

/**
 * "Ask about upgrading" on a free chair's Add-ons page. The super admin is
 * emailed who asked and for which site, with replies going to the asker,
 * and the ask is in the audit log. One ask a day for each site. No price
 * is shown and nothing is charged: the super admin changes the level.
 */
export async function askAboutUpgrading(context: SiteContext, now: Date = new Date()): Promise<UpgradeAsk> {
  const { site, viewer } = context;
  if (site.accountLevel !== "free") return { ok: false, message: UPGRADE_NOT_NEEDED };
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const earlier = await platformDb()
    .select({ id: schema.auditLog.id })
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.siteId, site.id), eq(schema.auditLog.action, "account.upgrade_asked"), gte(schema.auditLog.createdAt, since)))
    .limit(1);
  if (earlier[0]) return { ok: true, message: UPGRADE_ALREADY };

  const role = context.actingAsSuperAdmin ? "Super admin" : ROLE_LABEL[context.role];
  const text = [
    `${viewer.name} asked about moving up from a free account.`,
    "",
    `Name: ${viewer.name}`,
    `Email: ${viewer.email}`,
    `Role: ${role}`,
    `Site: ${site.name}`,
    `Address: ${await primaryAddress(site)}`,
    `Account: ${LEVEL_LABEL[site.accountLevel]}`,
    "",
    "To change their account, open All chair sites and choose a level under Account levels.",
    `Reply to this email to answer ${viewer.name} directly.`,
  ].join("\n");
  let delivered = 0;
  for (const to of superAdminEmails()) {
    const result = await sendEmail({ siteId: site.id, kind: "upgrade_question", to, sender: "noreply", replyTo: viewer.email, subject: `${viewer.name} asked about upgrading`, text });
    if (result.status !== "failed") delivered += 1;
  }
  // Nobody heard the question, so it does not count as today's ask.
  if (delivered === 0) return { ok: false, message: UPGRADE_FAILED };
  await recordAudit({ siteId: site.id, actorUserId: viewer.userId, action: "account.upgrade_asked", targetType: "site", targetId: site.id, metadata: { role: context.actingAsSuperAdmin ? "super_admin" : context.role } });
  return { ok: true, message: UPGRADE_SENT };
}
