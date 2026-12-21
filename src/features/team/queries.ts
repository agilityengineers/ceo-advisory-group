import "server-only";
import { and, asc, eq, gt, inArray, isNull, or } from "drizzle-orm";
import { capabilitiesFor, type Capability } from "@/server/auth/permissions";
import { schema, siteDb } from "@/server/db/client";
import type { SiteRole } from "@/server/db/schema";
import { TEAM_ROLES } from "./rules";

/**
 * The people who can sign in to one site: its members, and the people
 * invited who have not signed in yet.
 */

export type TeamPerson = {
  kind: "member" | "invitation";
  id: string;
  name: string;
  email: string;
  role: SiteRole;
  status: "active" | "invited";
  /** The stored list of screens for an assistant; null means the usual two. */
  grants: string[] | null;
  /** The screens an assistant holds, worked out from `grants`. */
  capabilities: Capability[];
  /** An assistant the super admin gave Full access. */
  fullAccess: boolean;
};

const ORDER: Record<string, number> = { chair: 0, co_chair: 1, assistant: 2 };

function invitedGrants(meta: Record<string, unknown>): string[] | null {
  const chosen = meta.capabilities;
  return Array.isArray(chosen) ? chosen.filter((c): c is string => typeof c === "string") : null;
}

export async function loadTeam(siteId: string): Promise<TeamPerson[]> {
  const { members, invitations, accepted } = await siteDb(siteId, async (tx) => ({
    members: await tx
      .select({
        id: schema.siteMembers.id,
        role: schema.siteMembers.role,
        capabilities: schema.siteMembers.capabilities,
        fullAccess: schema.siteMembers.fullAccess,
        email: schema.users.email,
        userFirst: schema.users.firstName,
        userLast: schema.users.lastName,
        profileFirst: schema.chairProfiles.firstName,
        profileLast: schema.chairProfiles.lastName,
      })
      .from(schema.siteMembers)
      .innerJoin(schema.users, eq(schema.users.id, schema.siteMembers.userId))
      .leftJoin(schema.chairProfiles, eq(schema.chairProfiles.memberId, schema.siteMembers.id))
      .where(and(eq(schema.siteMembers.status, "active"), inArray(schema.siteMembers.role, [...TEAM_ROLES])))
      .orderBy(asc(schema.siteMembers.createdAt)),
    invitations: await tx
      .select()
      .from(schema.invitations)
      .where(
        and(
          eq(schema.invitations.status, "pending"),
          inArray(schema.invitations.role, [...TEAM_ROLES]),
          or(isNull(schema.invitations.expiresAt), gt(schema.invitations.expiresAt, new Date())),
        ),
      )
      .orderBy(asc(schema.invitations.createdAt)),
    // The name someone was invited under, for people whose sign-in has no name.
    accepted: await tx
      .select({ email: schema.invitations.email, name: schema.invitations.name })
      .from(schema.invitations)
      .where(eq(schema.invitations.status, "accepted")),
  }));

  const memberEmails = new Set(members.map((m) => m.email));
  const people: TeamPerson[] = [
    ...members.map((m): TeamPerson => ({
      kind: "member",
      id: m.id,
      name:
        [m.profileFirst, m.profileLast].filter(Boolean).join(" ").trim() ||
        [m.userFirst, m.userLast].filter(Boolean).join(" ").trim() ||
        accepted.find((a) => a.email === m.email && a.name)?.name ||
        m.email,
      email: m.email,
      role: m.role,
      status: "active",
      grants: m.role === "assistant" ? m.capabilities : null,
      capabilities: [...capabilitiesFor(m.role, m.capabilities, m.fullAccess)],
      fullAccess: m.role === "assistant" && m.fullAccess,
    })),
    ...invitations
      .filter((i) => !memberEmails.has(i.email))
      .map((i): TeamPerson => {
        const grants = i.role === "assistant" ? invitedGrants(i.meta) : null;
        return {
          kind: "invitation",
          id: i.id,
          name: i.name || i.email,
          email: i.email,
          role: i.role,
          status: "invited",
          grants,
          capabilities: [...capabilitiesFor(i.role, grants)],
          fullAccess: false,
        };
      }),
  ];
  // Stable: chair, co-chair, assistants, each in the order they joined.
  return people
    .map((person, index) => ({ person, index }))
    .sort((a, b) => ORDER[a.person.role] - ORDER[b.person.role] || a.index - b.index)
    .map(({ person }) => person);
}
