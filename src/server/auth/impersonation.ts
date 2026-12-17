import "server-only";
import { and, eq, gt, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { cookies } from "next/headers";
import { cache } from "react";
import { sha256 } from "@/server/crypto";
import { platformDb, schema } from "@/server/db/client";
import { currentIdentity, type Identity } from "./identity";

/**
 * "View as": the super admin using the platform as another person, to see
 * exactly what that person sees.
 *
 * The super admin stays signed in as themselves. Starting it stores one
 * row (`impersonations`) and gives the browser a random token in a cookie;
 * only the token's hash is kept. While that row is good, `getViewer`
 * answers with the other person, so every page and action checks that
 * person's access, never the super admin's.
 *
 * This file only reads. Starting and stopping live with the super admin's
 * People screen (`src/features/admin/people/store.ts`), which checks for
 * the super admin itself.
 *
 * A "View as" is good only while all of these hold, each checked on every
 * request:
 *   - the token matches a row that has not been ended and has not expired;
 *   - the person really signed in is the super admin who started it;
 *   - it is the same sign-in it was started in, so signing out ends it;
 *   - the person being viewed as is not a super admin.
 */

export const IMPERSONATION_COOKIE = "cag_view_as";

/** It ends on its own after this long. Worked out when a page is read: there is no timer. */
export const IMPERSONATION_MINUTES = 60;

export type Impersonation = {
  id: string;
  /** The super admin who is really signed in. */
  adminUserId: string;
  /** The person they are viewing as. */
  targetUserId: string;
  expiresAt: Date;
};

/** 32 random bytes, as `randomToken` writes them. Anything else is not ours. */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export function impersonationCookieOptions(production: boolean) {
  return { httpOnly: true, sameSite: "lax" as const, secure: production, path: "/", maxAge: IMPERSONATION_MINUTES * 60 };
}

/** What is kept of the sign-in a "View as" was started in. */
export function sessionHashFor(sessionId: string | null | undefined): string | null {
  return sessionId ? sha256(sessionId) : null;
}

/** The rules on their own, for the tests: the "View as" a token stands for, if it is this person's and still good. */
export async function resolveImpersonation(
  token: string | null | undefined,
  identity: Pick<Identity, "externalId" | "sessionId">,
  now: Date = new Date(),
): Promise<Impersonation | null> {
  if (!token || !TOKEN.test(token)) return null;
  const admin = alias(schema.users, "admin");
  const target = alias(schema.users, "target");
  const rows = await platformDb()
    .select({
      id: schema.impersonations.id,
      adminUserId: schema.impersonations.adminUserId,
      targetUserId: schema.impersonations.targetUserId,
      sessionHash: schema.impersonations.sessionHash,
      expiresAt: schema.impersonations.expiresAt,
    })
    .from(schema.impersonations)
    .innerJoin(admin, eq(admin.id, schema.impersonations.adminUserId))
    .innerJoin(target, eq(target.id, schema.impersonations.targetUserId))
    .where(
      and(
        eq(schema.impersonations.tokenHash, sha256(token)),
        isNull(schema.impersonations.endedAt),
        gt(schema.impersonations.expiresAt, now),
        // The person really signed in started it, and is still the super admin.
        eq(admin.clerkUserId, identity.externalId),
        eq(admin.isSuperAdmin, true),
        // Nobody is ever viewed as a super admin.
        eq(target.isSuperAdmin, false),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  // Tied to the sign-in it was started in: after signing out and in again it is gone.
  if (row.sessionHash !== sessionHashFor(identity.sessionId)) return null;
  return { id: row.id, adminUserId: row.adminUserId, targetUserId: row.targetUserId, expiresAt: row.expiresAt };
}

async function cookieToken(): Promise<string | null> {
  try {
    return (await cookies()).get(IMPERSONATION_COOKIE)?.value ?? null;
  } catch {
    // No request to read: a script, or a test calling a store directly. Nobody is viewing as anyone.
    return null;
  }
}

/**
 * The "View as" this request is in, or null. Without the cookie it costs
 * nothing; with it, one query. The audit log asks this too, so what the
 * super admin does as someone else is recorded under their own name.
 */
export const currentImpersonation = cache(async (): Promise<Impersonation | null> => {
  const token = await cookieToken();
  if (!token) return null;
  const identity = await currentIdentity();
  if (!identity) return null;
  return resolveImpersonation(token, identity);
});
