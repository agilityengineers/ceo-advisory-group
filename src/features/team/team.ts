import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { recordAudit } from "@/server/audit";
import {
  ASSISTANT_GRANTABLE,
  capabilitiesFor,
  cleanGrants,
  isChairRole,
  ROLE_LABEL,
  type Capability,
} from "@/server/auth/permissions";
import { schema, siteDb } from "@/server/db/client";
import type { SiteRole } from "@/server/db/schema";
import { createInvitation, ONBOARDING_META, revokeSignUpTicket } from "@/server/invitations";
import { logInvite } from "@/server/invite-links";
import { sendSiteEmail } from "@/server/services/email";
import {
  canChangeAccess,
  canGrantFullAccess,
  canInvite,
  canRemove,
  roleChoices,
  TEAM_ROLES,
  type TeamActor,
  type TeamTarget,
} from "./rules";

/**
 * Changes to who can sign in to a site. Every function looks the person
 * up through the site's own door and applies the rules in rules.ts to
 * what it finds, never to what the browser sent.
 */

export class TeamError extends Error {}

export type TeamContext = {
  site: { id: string; name: string };
  actor: TeamActor & { userId: string; name: string };
  /** The Co-chairs feature is on for the site. */
  coChairsOn: boolean;
};

const NOT_ALLOWED = "You do not have access to do that.";

type Found = TeamTarget & { email: string; grants: string[] | null; clerkInvitationId: string | null };

async function find(siteId: string, kind: "member" | "invitation", id: string): Promise<Found> {
  if (!z.uuid().safeParse(id).success) throw new TeamError("That person was not found.");
  const found = await siteDb(siteId, async (tx): Promise<Found | null> => {
    if (kind === "member") {
      const rows = await tx
        .select({
          id: schema.siteMembers.id,
          role: schema.siteMembers.role,
          capabilities: schema.siteMembers.capabilities,
          fullAccess: schema.siteMembers.fullAccess,
          email: schema.users.email,
        })
        .from(schema.siteMembers)
        .innerJoin(schema.users, eq(schema.users.id, schema.siteMembers.userId))
        .where(and(eq(schema.siteMembers.id, id), eq(schema.siteMembers.status, "active")))
        .limit(1);
      const row = rows[0];
      return row
        ? {
            kind,
            id: row.id,
            role: row.role,
            fullAccess: row.fullAccess,
            email: row.email,
            grants: row.capabilities,
            clerkInvitationId: null,
          }
        : null;
    }
    const rows = await tx
      .select()
      .from(schema.invitations)
      .where(and(eq(schema.invitations.id, id), eq(schema.invitations.status, "pending")))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    const chosen = row.meta.capabilities;
    return {
      kind,
      id: row.id,
      role: row.role,
      email: row.email,
      grants: Array.isArray(chosen) ? chosen.filter((c): c is string => typeof c === "string") : null,
      clerkInvitationId: row.clerkInvitationId,
    };
  });
  if (!found || !TEAM_ROLES.includes(found.role)) throw new TeamError("That person was not found.");
  return found;
}

const inviteSchema = z.object({
  // Tidied first: an address pasted with a space around it is still an address.
  email: z.string().trim().toLowerCase().max(254).pipe(z.email("Enter the person's email address.")),
  role: z.enum(["co_chair", "assistant"]),
});

/** "Send invite": records the invitation and emails the link in the chair's name. */
export async function invitePerson(
  context: TeamContext,
  input: { email: string; role: string },
): Promise<{ email: string; role: SiteRole; emailed: boolean; emailError?: string }> {
  const parsed = inviteSchema.safeParse(input);
  if (!parsed.success) throw new TeamError(parsed.error.issues[0]?.message ?? "Enter the person's email address.");
  const { email, role } = parsed.data;
  const { site, actor } = context;

  if (!canInvite(actor, role, context.coChairsOn)) {
    throw new TeamError(
      role === "co_chair" && actor.isChair ? "Co-chairs are not switched on for this site." : NOT_ALLOWED,
    );
  }

  const { id: invitationId, acceptUrl } = await siteDb(site.id, async (tx) => {
    const member = await tx
      .select({ id: schema.siteMembers.id })
      .from(schema.siteMembers)
      .innerJoin(schema.users, eq(schema.users.id, schema.siteMembers.userId))
      .where(
        and(
          eq(schema.users.email, email),
          eq(schema.siteMembers.status, "active"),
          inArray(schema.siteMembers.role, [...TEAM_ROLES]),
        ),
      )
      .limit(1);
    if (member[0]) throw new TeamError("That person can already sign in to this site.");
    const waiting = await tx
      .select({ id: schema.invitations.id })
      .from(schema.invitations)
      .where(and(eq(schema.invitations.email, email), eq(schema.invitations.status, "pending")))
      .limit(1);
    if (waiting[0]) throw new TeamError("An invitation is already waiting for that address. Remove it to send a new one.");

    const invitation = await createInvitation({ siteId: site.id, email, role, invitedByUserId: actor.userId }, tx);
    await recordAudit(
      {
        siteId: site.id,
        actorUserId: actor.userId,
        action: "team.invited",
        targetType: "invitation",
        targetId: invitation.id,
        metadata: { email, role },
      },
      tx,
    );
    return { id: invitation.id, acceptUrl: invitation.acceptUrl };
  });

  const as = role === "co_chair" ? "a co-chair" : "an assistant";
  const sent = await sendSiteEmail({
    siteId: site.id,
    kind: "team_invitation",
    to: email,
    sender: "invite",
    subject: `You are invited to ${site.name}`,
    button: "Set your password",
    text: [
      "Hello,",
      "",
      `${actor.name} has invited you to ${site.name} as ${as}.`,
      "",
      "Use this link to set your own password and sign in:",
      acceptUrl,
      "",
      "The link works for 30 days.",
    ].join("\n"),
  });
  logInvite(sent.status === "failed" ? "failed" : "sent", invitationId, sent.status === "failed" ? "email not sent" : role);
  return { email, role, emailed: sent.status !== "failed", emailError: sent.status === "failed" ? sent.error : undefined };
}

/** Removes a member, or takes back an invitation that has not been used. */
export async function removePerson(context: TeamContext, kind: "member" | "invitation", id: string): Promise<void> {
  const { site, actor } = context;
  const target = await find(site.id, kind, id);
  if (!canRemove(actor, target)) {
    throw new TeamError(
      target.kind === "member" && target.id === actor.memberId
        ? "You cannot remove yourself."
        : target.role === "assistant"
          ? NOT_ALLOWED
          : `Only the super admin can remove a ${ROLE_LABEL[target.role].toLowerCase()}.`,
    );
  }
  await siteDb(site.id, async (tx) => {
    if (target.kind === "member") {
      await tx
        .update(schema.siteMembers)
        .set({ status: "removed", removedAt: new Date() })
        .where(eq(schema.siteMembers.id, target.id));
    } else {
      await tx.update(schema.invitations).set({ status: "revoked" }).where(eq(schema.invitations.id, target.id));
    }
    await recordAudit(
      {
        siteId: site.id,
        actorUserId: actor.userId,
        action: target.kind === "member" ? "team.removed" : "team.invitation_removed",
        targetType: target.kind,
        targetId: target.id,
        metadata: { email: target.email, role: target.role },
      },
      tx,
    );
  });
  if (target.kind === "invitation") await revokeSignUpTicket(target.clerkInvitationId);
}

/** Changes a person between co-chair and assistant. */
export async function changeRole(
  context: TeamContext,
  kind: "member" | "invitation",
  id: string,
  role: string,
): Promise<void> {
  const { site, actor } = context;
  const target = await find(site.id, kind, id);
  const next = z.enum(["co_chair", "assistant"]).safeParse(role);
  if (!next.success) throw new TeamError(NOT_ALLOWED);
  if (next.data === target.role) return;
  if (!roleChoices(actor, target, context.coChairsOn).includes(next.data)) {
    throw new TeamError(
      target.kind === "member" && target.role === "co_chair" && actor.isChair
        ? "Only the super admin can change a co-chair to an assistant."
        : NOT_ALLOWED,
    );
  }
  await siteDb(site.id, async (tx) => {
    if (target.kind === "member") {
      // A new role starts from that role's usual access, and Full access does not carry over.
      await tx
        .update(schema.siteMembers)
        .set({ role: next.data, capabilities: null, fullAccess: false, roleSince: new Date() })
        .where(eq(schema.siteMembers.id, target.id));
      // An assistant is never part of a group: a co-chair made an assistant stops leading every group.
      if (next.data === "assistant") {
        await tx.delete(schema.groupChairs).where(eq(schema.groupChairs.memberId, target.id));
      }
    } else {
      // The screens chosen for an assistant go with the old role. A co-chair starts with Get started, as one invited as a co-chair would.
      await tx
        .update(schema.invitations)
        .set({ role: next.data, meta: isChairRole(next.data) ? { [ONBOARDING_META]: true } : {} })
        .where(eq(schema.invitations.id, target.id));
    }
    await recordAudit(
      {
        siteId: site.id,
        actorUserId: actor.userId,
        action: "team.role_changed",
        targetType: target.kind,
        targetId: target.id,
        metadata: { email: target.email, from: target.role, to: next.data },
      },
      tx,
    );
  });
}

/** Switches one screen on or off for one assistant. */
export async function setAssistantAccess(
  context: TeamContext,
  kind: "member" | "invitation",
  id: string,
  capability: string,
  enabled: boolean,
): Promise<void> {
  const { site, actor } = context;
  const target = await find(site.id, kind, id);
  if (!canChangeAccess(actor, target)) {
    throw new TeamError("Only a chair can change what an assistant can use.");
  }
  if (!ASSISTANT_GRANTABLE.includes(capability as Capability)) throw new TeamError("That screen does not exist.");

  const held = new Set<string>(capabilitiesFor("assistant", target.grants));
  if (enabled) held.add(capability);
  else held.delete(capability);
  const grants = cleanGrants([...held]);

  await siteDb(site.id, async (tx) => {
    if (target.kind === "member") {
      await tx.update(schema.siteMembers).set({ capabilities: grants }).where(eq(schema.siteMembers.id, target.id));
    } else {
      await tx
        .update(schema.invitations)
        .set({ meta: { capabilities: grants } })
        .where(eq(schema.invitations.id, target.id));
    }
    await recordAudit(
      {
        siteId: site.id,
        actorUserId: actor.userId,
        action: "team.access_changed",
        targetType: target.kind,
        targetId: target.id,
        metadata: { email: target.email, capability, enabled },
      },
      tx,
    );
  });
}

/**
 * Turns Full access on or off for one assistant: everything a chair does
 * on the site, every screen now and later, keys included, while they stay
 * an assistant who is never named on a page or ticked on a group. Only
 * the super admin, signed in as themselves, may do it.
 */
export async function setFullAccess(context: TeamContext, id: string, enabled: boolean): Promise<void> {
  const { site, actor } = context;
  if (!actor.isSuperAdmin) throw new TeamError("Only the super admin can give an assistant full access.");
  const target = await find(site.id, "member", id);
  if (!canGrantFullAccess(actor, target)) throw new TeamError("Only an assistant who has signed in can be given full access.");
  if (target.fullAccess === enabled) return;
  await siteDb(site.id, async (tx) => {
    await tx.update(schema.siteMembers).set({ fullAccess: enabled }).where(eq(schema.siteMembers.id, target.id));
    await recordAudit(
      {
        siteId: site.id,
        actorUserId: actor.userId,
        action: "team.full_access_changed",
        targetType: "member",
        targetId: target.id,
        metadata: { email: target.email, enabled },
      },
      tx,
    );
  });
}
