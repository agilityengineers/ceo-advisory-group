import "server-only";
import { eq } from "drizzle-orm";
import { recordAudit } from "@/server/audit";
import { platformDb, schema, type SiteTx } from "@/server/db/client";
import { createInvitation } from "@/server/invitations";
import { checkSlug, slugProblemMessage } from "@/server/tenancy/slugs";
import { forgetSiteCache, type SiteRecord } from "@/server/tenancy/sites";

/**
 * Making a chair site. The super admin's "Add a chair site" and a chair's
 * own join link from Chair outreach both come here, so a site starts the
 * same way whichever door it came through: the launch defaults in the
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
  return !taken[0];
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
        .values({ slug: input.slug, name: input.siteName, createdByUserId: input.createdByUserId })
        .returning();
      const site = created[0];
      await tx.insert(schema.siteEmailSettings).values({ siteId: site.id });
      await tx.insert(schema.taVerifications).values({ siteId: site.id });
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
          metadata: { slug: site.slug, chairEmail: input.chairEmail, ...input.auditMetadata },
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
