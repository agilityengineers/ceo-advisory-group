import "server-only";
import { and, eq, gt, isNull, or } from "drizzle-orm";
import { cache } from "react";
import { recordAudit } from "@/server/audit";
import { platformDb, schema, type SiteTx } from "@/server/db/client";
import type { SiteRole } from "@/server/db/schema";
import { superAdminEmails } from "@/server/env";
import { ONBOARDING_META } from "@/server/invitations";
import { logInvite } from "@/server/invite-links";
import { logError } from "@/server/log";
import { cleanGrants, isChairRole } from "./permissions";
import { currentIdentity, type Identity } from "./identity";
import { currentImpersonation } from "./impersonation";

export type Membership = {
  memberId: string;
  siteId: string;
  siteSlug: string;
  siteName: string;
  role: SiteRole;
  /** An assistant's own list of screens. Null means the role's usual ones. */
  capabilities: string[] | null;
  /** An assistant the super admin gave Full access: everything a chair does on this site. */
  fullAccess?: boolean;
};

/** The signed-in person as the platform knows them. Safe to pass to pages. */
export type Viewer = {
  userId: string;
  email: string;
  name: string;
  isSuperAdmin: boolean;
  memberships: Membership[];
  /**
   * Set while the super admin is viewing as this person: who is really
   * signed in. Everything else here is the person being viewed as, so
   * every check that reads a viewer checks that person's access.
   */
  impersonatedBy?: { userId: string; email: string; name: string } | null;
};

type UserRow = typeof schema.users.$inferSelect;

const STARTER_FIELDS = ["firstName", "lastName", "title", "phone", "publicEmail", "shortBio", "linkedinUrl", "vistageUrl", "bookingUrl"] as const;

/** The profile fields an invitation carries under `meta.profile`, if any. */
function starterProfile(meta: Record<string, unknown>): Partial<Record<(typeof STARTER_FIELDS)[number], string>> | null {
  const raw = meta.profile;
  if (!raw || typeof raw !== "object") return null;
  const found: Partial<Record<(typeof STARTER_FIELDS)[number], string>> = {};
  for (const field of STARTER_FIELDS) {
    const value = (raw as Record<string, unknown>)[field];
    if (typeof value === "string" && value.trim()) found[field] = value.trim().slice(0, 1000);
  }
  return Object.keys(found).length > 0 ? found : null;
}

/** An invitation that has just become a membership, for the welcome email. */
type Claimed = { siteId: string; role: SiteRole; email: string; name: string | null };

/**
 * Tells each person they are in, and where to sign in next time. After the
 * memberships are kept, never before, and never in the way of signing in.
 * Loaded only now: the email service reads settings that read the viewer.
 */
async function welcome(claimed: Claimed[]): Promise<void> {
  if (claimed.length === 0) return;
  try {
    const { sendWelcomes } = await import("@/server/welcome");
    await sendWelcomes(claimed);
  } catch (error) {
    logError("The welcome email could not be sent", error);
  }
}

/** Turns invitations waiting for an email address into site memberships. */
async function claimWaitingInvitations(tx: SiteTx, userId: string, email: string): Promise<Claimed[]> {
  const waiting = await tx
    .select()
    .from(schema.invitations)
    .where(
      and(
        eq(schema.invitations.email, email),
        eq(schema.invitations.status, "pending"),
        or(isNull(schema.invitations.expiresAt), gt(schema.invitations.expiresAt, new Date())),
      ),
    );
  for (const invitation of waiting) {
    // A chair may have chosen an assistant's screens before they signed in.
    const chosen = invitation.meta.capabilities;
    const capabilities =
      invitation.role === "assistant" && Array.isArray(chosen)
        ? cleanGrants(chosen.filter((c): c is string => typeof c === "string"))
        : null;
    const member = await tx
      .insert(schema.siteMembers)
      .values({ siteId: invitation.siteId, userId, role: invitation.role, capabilities })
      .onConflictDoUpdate({
        target: [schema.siteMembers.siteId, schema.siteMembers.userId],
        set: { role: invitation.role, status: "active", removedAt: null, capabilities, roleSince: new Date() },
      })
      .returning({ id: schema.siteMembers.id });
    // A Trusted Advisor's profile waits for them under their invitation.
    if (invitation.role === "advisor") {
      await tx
        .update(schema.advisors)
        .set({ memberId: member[0].id, updatedAt: new Date() })
        .where(and(eq(schema.advisors.siteId, invitation.siteId), eq(schema.advisors.invitationId, invitation.id)));
    }
    // A chair's invitation can carry the profile their site was set up
    // with. It becomes their own profile now, unless they already have one.
    const starter = isChairRole(invitation.role) ? starterProfile(invitation.meta) : null;
    if (starter) {
      await tx
        .insert(schema.chairProfiles)
        .values({ siteId: invitation.siteId, memberId: member[0].id, ...starter })
        .onConflictDoNothing();
    }
    // A new chair or co-chair leads every group the site has; the chair can untick them on a group.
    if (isChairRole(invitation.role)) {
      const groups = await tx.select({ id: schema.groups.id, sort: schema.groups.sort }).from(schema.groups).where(eq(schema.groups.siteId, invitation.siteId));
      for (const group of groups) {
        await tx
          .insert(schema.groupChairs)
          .values({ siteId: invitation.siteId, groupId: group.id, memberId: member[0].id, sort: group.sort })
          .onConflictDoNothing();
      }
    }
    // An invitation that asked for the guided set-up starts it now: the chair is sent to Get started.
    if (isChairRole(invitation.role) && invitation.meta[ONBOARDING_META] === true) {
      await tx.insert(schema.chairOnboarding).values({ siteId: invitation.siteId, memberId: member[0].id }).onConflictDoNothing();
    }
    await tx
      .update(schema.invitations)
      .set({ status: "accepted", acceptedAt: new Date() })
      .where(eq(schema.invitations.id, invitation.id));
    logInvite("accepted", invitation.id, invitation.role);
    await recordAudit(
      {
        siteId: invitation.siteId,
        actorUserId: userId,
        action: "invitation.accepted",
        targetType: "invitation",
        targetId: invitation.id,
        metadata: { role: invitation.role },
      },
      tx,
    );
  }
  return waiting.map((invitation) => ({ siteId: invitation.siteId, role: invitation.role, email: invitation.email, name: invitation.name }));
}

/**
 * For someone who already has an account and is invited to another site:
 * claims what is waiting for them. Returns how many were claimed.
 */
export async function claimInvitations(viewer: Pick<Viewer, "userId" | "email" | "impersonatedBy">): Promise<number> {
  // Accepting an invitation is the person's own doing. The super admin viewing as them leaves it waiting.
  if (viewer.impersonatedBy) return 0;
  const claimed = await platformDb().transaction((tx) => claimWaitingInvitations(tx, viewer.userId, viewer.email));
  await welcome(claimed);
  return claimed.length;
}

/**
 * Creates our record of a person the first time they sign in, and turns
 * any invitations waiting for their email address into memberships.
 */
async function provision(identity: Identity): Promise<UserRow | null> {
  const profile = await identity.loadProfile();
  if (!profile) return null;
  const db = platformDb();
  const makeSuperAdmin = superAdminEmails().includes(profile.email);

  let claimed: Claimed[] = [];
  const row = await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(schema.users)
      .values({
        clerkUserId: identity.externalId,
        email: profile.email,
        firstName: profile.firstName,
        lastName: profile.lastName,
        isSuperAdmin: makeSuperAdmin,
        lastSeenAt: new Date(),
      })
      .onConflictDoUpdate({
        target: schema.users.email,
        set: {
          clerkUserId: identity.externalId,
          lastSeenAt: new Date(),
          ...(makeSuperAdmin ? { isSuperAdmin: true } : {}),
        },
      })
      .returning();
    const user = inserted[0];

    claimed = await claimWaitingInvitations(tx, user.id, profile.email);
    return user;
  });
  await welcome(claimed);
  return row;
}

async function loadMemberships(userId: string): Promise<Membership[]> {
  const rows = await platformDb()
    .select({
      memberId: schema.siteMembers.id,
      siteId: schema.sites.id,
      siteSlug: schema.sites.slug,
      siteName: schema.sites.name,
      role: schema.siteMembers.role,
      capabilities: schema.siteMembers.capabilities,
      fullAccess: schema.siteMembers.fullAccess,
    })
    .from(schema.siteMembers)
    .innerJoin(schema.sites, eq(schema.sites.id, schema.siteMembers.siteId))
    .where(
      and(
        eq(schema.siteMembers.userId, userId),
        eq(schema.siteMembers.status, "active"),
        eq(schema.sites.status, "active"),
      ),
    );
  return rows;
}

function toViewer(user: UserRow, memberships: Membership[]): Viewer {
  const name = [user.firstName, user.lastName].filter(Boolean).join(" ").trim();
  return {
    userId: user.id,
    email: user.email,
    name: name || user.email,
    isSuperAdmin: user.isSuperAdmin,
    memberships,
  };
}

/**
 * The person who is really signed in, or null, whoever they are viewing
 * as. Only "View as" itself asks this (the bar that shows it, and the
 * action that ends it): everything else asks `getViewer`.
 */
export const getSignedInViewer = cache(async (): Promise<Viewer | null> => {
  const identity = await currentIdentity();
  if (!identity) return null;

  const db = platformDb();
  const found = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.clerkUserId, identity.externalId))
    .limit(1);
  const user = found[0] ?? (await provision(identity));
  if (!user) return null;
  return toViewer(user, await loadMemberships(user.id));
});

/**
 * The signed-in person, or null. Cached for the length of one request, so
 * every page, layout and action can ask without repeating the work.
 *
 * While the super admin is viewing as someone, this is that person, with
 * `impersonatedBy` saying who is really there. They are never a super
 * admin, so no super admin screen or action opens while it lasts.
 */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const signedIn = await getSignedInViewer();
  // Only a super admin can view as someone: the cookie means nothing on anyone else.
  if (!signedIn?.isSuperAdmin) return signedIn;
  const acting = await currentImpersonation();
  if (!acting || acting.adminUserId !== signedIn.userId) return signedIn;

  const found = await platformDb().select().from(schema.users).where(eq(schema.users.id, acting.targetUserId)).limit(1);
  const user = found[0];
  if (!user || user.isSuperAdmin) return signedIn;
  return {
    ...toViewer(user, await loadMemberships(user.id)),
    impersonatedBy: { userId: signedIn.userId, email: signedIn.email, name: signedIn.name },
  };
});
