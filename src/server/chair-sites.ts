import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { AccountLevel } from "@/features/access/levels";
import { recordAudit } from "@/server/audit";
import { platformDb, schema, type SiteTx } from "@/server/db/client";
import { createInvitation } from "@/server/invitations";
import { INVITE_DAYS, renewInviteToken } from "@/server/invite-links";
import { sendEmail, type SendResult } from "@/server/services/email";
import { checkSlug, slugProblemMessage } from "@/server/tenancy/slugs";
import { forgetSiteCache, starterAddress, type SiteRecord } from "@/server/tenancy/sites";

/**
 * Making a chair site. The super admin's "Add a chair site" and a chair's
 * own join link from Chair outreach both come here, so a site starts the
 * same way whichever door it came through: its account level (Free
 * unless the super admin chose another), the launch defaults in the
 * feature registry (no switch rows), its email settings, its Trusted
 * Advisor verification record, and an invitation for its chair.
 */

export class ChairSiteError extends Error {
  constructor(
    message: string,
    /** The form field the problem is about. */
    readonly field: "slug" | null = null,
  ) {
    super(message);
    this.name = "ChairSiteError";
  }
}

export const SLUG_TAKEN = "Another site already uses that address. Choose another.";

export type NewChairSite = {
  siteName: string;
  slug: string;
  chairName: string;
  chairEmail: string;
  /** What the account starts with. A chair who joins by themselves starts Free. */
  level?: AccountLevel;
  /** Who set it up: the super admin, or the one whose outreach link was used. */
  createdByUserId: string | null;
  /** The chair's starting profile, which becomes theirs when they first sign in. */
  profile?: { firstName: string; lastName: string };
  /** Kept in the audit log with the new site. */
  auditMetadata?: Record<string, unknown>;
  /** More work to do in the same transaction, such as marking a join link used. */
  alsoInTransaction?: (tx: SiteTx, site: SiteRecord) => Promise<void>;
};

/** True when no site has this address yet. */
export async function slugIsFree(slug: string): Promise<boolean> {
  const taken = await platformDb().select({ id: schema.sites.id }).from(schema.sites).where(eq(schema.sites.slug, slug)).limit(1);
  if (taken[0]) return false;
  // Nor may it be a name another site holds under the root domain.
  const named = await platformDb().select({ id: schema.siteAddresses.id }).from(schema.siteAddresses).where(eq(schema.siteAddresses.label, slug)).limit(1);
  return !named[0];
}

function isUniqueViolation(error: unknown): boolean {
  const code = (error as { code?: string; cause?: { code?: string } } | null)?.code ?? (error as { cause?: { code?: string } } | null)?.cause?.code;
  return code === "23505";
}

/**
 * Creates the site and its chair's invitation. Throws ChairSiteError with
 * a message for the person filling in the form when the address cannot
 * be used. Returns the link the chair uses to set their password.
 */
export async function createChairSite(input: NewChairSite): Promise<{ site: SiteRecord; invitationId: string; acceptUrl: string }> {
  const problem = checkSlug(input.slug);
  if (problem) throw new ChairSiteError(slugProblemMessage(problem), "slug");
  if (!(await slugIsFree(input.slug))) throw new ChairSiteError(SLUG_TAKEN, "slug");

  try {
    const made = await platformDb().transaction(async (tx) => {
      const created = await tx
        .insert(schema.sites)
        .values({ slug: input.slug, name: input.siteName, accountLevel: input.level ?? "free", createdByUserId: input.createdByUserId })
        .returning();
      const site = created[0];
      await tx.insert(schema.siteEmailSettings).values({ siteId: site.id });
      const invitation = await createInvitation(
        {
          siteId: site.id,
          email: input.chairEmail,
          name: input.chairName,
          role: "chair",
          invitedByUserId: input.createdByUserId,
          meta: input.profile ? { profile: input.profile } : {},
        },
        tx,
      );
      await recordAudit(
        {
          siteId: site.id,
          actorUserId: input.createdByUserId,
          action: "site.created",
          targetType: "site",
          targetId: site.id,
          metadata: { slug: site.slug, chairEmail: input.chairEmail, level: site.accountLevel, ...input.auditMetadata },
        },
        tx,
      );
      if (input.alsoInTransaction) await input.alsoInTransaction(tx, site);
      return { site, invitationId: invitation.id, acceptUrl: invitation.acceptUrl };
    });
    forgetSiteCache();
    return made;
  } catch (error) {
    // Two people asking for the same address at once: the database decides.
    if (isUniqueViolation(error)) throw new ChairSiteError(SLUG_TAKEN, "slug");
    throw error;
  }
}

export type WaitingChair = { invitationId: string; siteId: string; email: string; name: string | null };

/**
 * The chair or co-chair invitation still waiting on a site, for an email
 * address when one is given: one nobody has signed in with yet, expired
 * or not. Taken-back and used ones are left out.
 */
export async function waitingChairInvitation(siteId: string, email?: string): Promise<WaitingChair | null> {
  const rows = await platformDb()
    .select()
    .from(schema.invitations)
    .where(
      and(
        eq(schema.invitations.siteId, siteId),
        inArray(schema.invitations.role, ["chair", "co_chair"]),
        inArray(schema.invitations.status, ["pending", "expired"]),
        ...(email ? [eq(schema.invitations.email, email.trim().toLowerCase())] : []),
      ),
    )
    .orderBy(desc(schema.invitations.createdAt))
    .limit(1);
  const row = rows[0];
  return row ? { invitationId: row.id, siteId: row.siteId, email: row.email, name: row.name } : null;
}

/**
 * A new, working link for a waiting chair invitation, for another 30
 * days. The old link stops working. Whatever stage Chair outreach shows,
 * this is the link that gets a chair signed in to the site already made
 * for them.
 */
export async function freshChairInviteLink(invitationId: string, now: Date = new Date()): Promise<string> {
  return renewInviteToken(invitationId, now);
}

/** The email that sends a chair their link to set a password, worded once for every way it goes out. */
export async function sendChairInviteEmail(input: {
  siteId: string;
  siteName: string;
  siteSlug: string;
  /** A free account has no site to point at yet: its chair writes their one page first. */
  freeAccount?: boolean;
  to: string;
  firstName: string;
  link: string;
  /** The super admin sending it, by name. */
  senderName?: string;
  replyTo?: string;
  kind?: string;
}): Promise<SendResult> {
  const address = starterAddress(input.siteSlug);
  return sendEmail({
    siteId: input.siteId,
    kind: input.kind ?? "chair_invitation",
    to: input.to,
    sender: "chairInvite",
    fromName: input.senderName || undefined,
    replyTo: input.replyTo,
    subject: "Your chair site is ready to set up",
    button: "Set your password",
    text: [
      `Hi ${input.firstName || "there"},`,
      "",
      `Your site is ready: ${input.siteName}.`,
      ...(input.freeAccount ? [] : [`It is live at ${address} and you can connect your own domain later.`]),
      "",
      "Use this link to set your password and sign in:",
      input.link,
      "",
      `The link works for ${INVITE_DAYS} days.`,
      ...(input.senderName ? ["", input.senderName] : []),
    ].join("\n"),
  });
}
