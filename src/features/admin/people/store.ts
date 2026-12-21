import "server-only";
import { and, asc, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import { recordAudit } from "@/server/audit";
import { NotAllowedError } from "@/server/auth/guards";
import { IMPERSONATION_MINUTES, sessionHashFor } from "@/server/auth/impersonation";
import { ROLE_LABEL } from "@/server/auth/permissions";
import type { Viewer } from "@/server/auth/viewer";
import { randomToken, sha256 } from "@/server/crypto";
import { platformDb, schema } from "@/server/db/client";

/**
 * People, and "View as": the super admin using the platform as one of
 * them, to see exactly what that person sees.
 *
 * This looks across every site, which only the super admin may do: every
 * function here checks for the super admin itself, whatever the page or
 * action already checked. A super admin who is already viewing as someone
 * is that person for the time being, so they are refused like anyone else
 * and must stop first.
 *
 * Starting it changes nobody's access and signs nobody in or out. It
 * stores one row and hands back a token for the super admin's own
 * browser; `src/server/auth/impersonation.ts` reads it on each request.
 */

export class ViewAsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ViewAsError";
  }
}

type Admin = Pick<Viewer, "userId" | "isSuperAdmin" | "impersonatedBy">;

function assertSuperAdmin(viewer: Admin) {
  if (!viewer.isSuperAdmin || viewer.impersonatedBy) throw new NotAllowedError();
}

export type PersonAccess = {
  /** "Chair", "Assistant", "Trusted Advisor" or "Event co-host". */
  role: string;
  /** The site it is on, by name. */
  site: string;
  /**
   * A co-chair or an assistant: the super admin can change their role
   * and an assistant's Full access from here. Left out for everyone else.
   */
  member?: { siteSlug: string; memberId: string; role: "co_chair" | "assistant"; fullAccess: boolean };
};

export type PersonRow = {
  userId: string;
  /** Their name, when the platform knows one. */
  name: string | null;
  email: string;
  /** What they can open, site by site. Empty when their account is linked to nothing. */
  access: PersonAccess[];
};

const fullName = (first: string | null, last: string | null) => [first, last].filter(Boolean).join(" ").trim();

/**
 * Everyone who has signed in, apart from super admins, with what each can
 * open, in order of name.
 */
export async function loadPeople(viewer: Admin): Promise<PersonRow[]> {
  assertSuperAdmin(viewer);
  const db = platformDb();
  const users = await db.select().from(schema.users).where(eq(schema.users.isSuperAdmin, false)).orderBy(asc(schema.users.email));
  if (users.length === 0) return [];
  const ids = users.map((user) => user.id);
  const emails = users.map((user) => user.email);

  const [members, invited, coHosting] = await Promise.all([
    db
      .select({
        userId: schema.siteMembers.userId,
        memberId: schema.siteMembers.id,
        role: schema.siteMembers.role,
        fullAccess: schema.siteMembers.fullAccess,
        siteSlug: schema.sites.slug,
        siteName: schema.sites.name,
        siteKind: schema.sites.kind,
        siteStatus: schema.sites.status,
        profileFirst: schema.chairProfiles.firstName,
        profileLast: schema.chairProfiles.lastName,
      })
      .from(schema.siteMembers)
      .innerJoin(schema.sites, eq(schema.sites.id, schema.siteMembers.siteId))
      .leftJoin(schema.chairProfiles, eq(schema.chairProfiles.memberId, schema.siteMembers.id))
      .where(and(inArray(schema.siteMembers.userId, ids), eq(schema.siteMembers.status, "active")))
      .orderBy(asc(schema.sites.name), asc(schema.siteMembers.createdAt)),
    // The name the person who invited them typed, for people whose account has none.
    db
      .select({ email: schema.invitations.email, name: schema.invitations.name })
      .from(schema.invitations)
      .where(and(inArray(schema.invitations.email, emails), eq(schema.invitations.status, "accepted")))
      .orderBy(desc(schema.invitations.acceptedAt)),
    db
      .select({ userId: schema.eventHosts.userId, siteName: schema.sites.name, siteStatus: schema.sites.status })
      .from(schema.eventHosts)
      .innerJoin(schema.sites, eq(schema.sites.id, schema.eventHosts.siteId))
      .where(and(inArray(schema.eventHosts.userId, ids), eq(schema.eventHosts.status, "accepted")))
      .orderBy(asc(schema.sites.name)),
  ]);

  const siteLabel = (name: string, kind: string, status: string) =>
    `${kind === "main" ? `${name} main site` : name}${status === "active" ? "" : " (suspended)"}`;

  return users
    .map((user) => {
      const own = members.filter((member) => member.userId === user.id);
      const profile = own.map((member) => fullName(member.profileFirst, member.profileLast)).find(Boolean);
      const typed = invited.find((invitation) => invitation.email === user.email && invitation.name?.trim())?.name?.trim();
      const access: PersonAccess[] = [
        ...own.map(
          (member): PersonAccess => ({
            role: member.role === "assistant" && member.fullAccess ? "Assistant with full access" : ROLE_LABEL[member.role],
            site: siteLabel(member.siteName, member.siteKind, member.siteStatus),
            ...(member.role === "co_chair" || member.role === "assistant"
              ? { member: { siteSlug: member.siteSlug, memberId: member.memberId, role: member.role, fullAccess: member.fullAccess } }
              : {}),
          }),
        ),
        ...coHosting
          .filter((host) => host.userId === user.id)
          // One line per site, however many of its events they co-host.
          .filter((host, index, all) => all.findIndex((other) => other.userId === host.userId && other.siteName === host.siteName) === index)
          .map((host) => ({ role: "Event co-host", site: siteLabel(host.siteName, "chair", host.siteStatus) })),
      ];
      return { userId: user.id, name: fullName(user.firstName, user.lastName) || profile || typed || null, email: user.email, access };
    })
    .sort((a, b) => (a.name ?? a.email).localeCompare(b.name ?? b.email, "en", { sensitivity: "base" }));
}

export type StartedViewAs = {
  /** Goes in the super admin's cookie, and nowhere else. Only its hash is stored. */
  token: string;
  expiresAt: Date;
  targetUserId: string;
};

/**
 * Starts viewing as one person. Anything still open for this super admin
 * is ended first, so there is one at most.
 */
export async function startViewingAs(
  viewer: Admin,
  input: { userId: string; sessionId: string | null },
  now: Date = new Date(),
): Promise<StartedViewAs> {
  assertSuperAdmin(viewer);
  const db = platformDb();
  const found = await db.select().from(schema.users).where(eq(schema.users.id, input.userId)).limit(1);
  const target = found[0];
  if (!target) throw new ViewAsError("That person is no longer here. Refresh the page and try again.");
  if (target.id === viewer.userId) throw new ViewAsError("That is your own account.");
  if (target.isSuperAdmin) throw new ViewAsError("You cannot view as another super admin.");

  const token = randomToken();
  const expiresAt = new Date(now.getTime() + IMPERSONATION_MINUTES * 60_000);
  await db.transaction(async (tx) => {
    await tx
      .update(schema.impersonations)
      .set({ endedAt: now })
      .where(and(eq(schema.impersonations.adminUserId, viewer.userId), isNull(schema.impersonations.endedAt), gt(schema.impersonations.expiresAt, now)));
    await tx.insert(schema.impersonations).values({
      adminUserId: viewer.userId,
      targetUserId: target.id,
      tokenHash: sha256(token),
      sessionHash: sessionHashFor(input.sessionId),
      startedAt: now,
      expiresAt,
    });
    await recordAudit(
      { actorUserId: viewer.userId, action: "view_as.started", targetType: "user", targetId: target.id, metadata: { minutes: IMPERSONATION_MINUTES } },
      tx,
    );
  });
  return { token, expiresAt, targetUserId: target.id };
}

/**
 * Ends whatever "View as" this super admin has open. Safe to call when
 * there is none: one that ran out on its own is left as it ended.
 *
 * `viewer` here is the person really signed in (`assertSuperAdminSelf`),
 * not the person being viewed as.
 */
export async function stopViewingAs(viewer: Pick<Viewer, "userId" | "isSuperAdmin">, now: Date = new Date()): Promise<number> {
  if (!viewer.isSuperAdmin) throw new NotAllowedError();
  return platformDb().transaction(async (tx) => {
    const ended = await tx
      .update(schema.impersonations)
      .set({ endedAt: now })
      .where(and(eq(schema.impersonations.adminUserId, viewer.userId), isNull(schema.impersonations.endedAt), gt(schema.impersonations.expiresAt, now)))
      .returning({ targetUserId: schema.impersonations.targetUserId });
    for (const row of ended) {
      await recordAudit({ actorUserId: viewer.userId, action: "view_as.stopped", targetType: "user", targetId: row.targetUserId }, tx);
    }
    return ended.length;
  });
}
