import "server-only";
import { eq } from "drizzle-orm";
import { platformDb, schema, type Db, type SiteTx } from "@/server/db/client";
import type { SiteRole } from "@/server/db/schema";
import { env } from "@/server/env";
import { isChairRole } from "@/server/auth/permissions";
import { appOrigin, inviteLink, newInviteToken } from "@/server/invite-links";
import { logWarning } from "@/server/log";

export { appOrigin };

/**
 * The mark on a chair's or co-chair's invitation that says they begin
 * with the guided set-up (`src/features/onboarding`). An invitation made
 * before that screen existed, or made by hand, carries none.
 */
export const ONBOARDING_META = "onboarding";

export type CreatedInvitation = {
  id: string;
  /** The link to put in the invitation email: `<app host>/invite/<token>`. */
  acceptUrl: string;
};

/**
 * Records an invitation and returns the link the person uses to accept it.
 *
 * The link leads to our own page on the app host, never straight to
 * Clerk: mail filters open links before the person does, and opening ours
 * uses nothing up (see invite-links.ts). The Clerk sign-up ticket is made
 * only when the person sends the "Set your password" form. Every
 * invitation goes out from the platform's own address through SendGrid,
 * worded by us; Clerk sends nothing.
 */
export async function createInvitation(
  input: {
    siteId: string;
    email: string;
    name?: string | null;
    role: SiteRole;
    invitedByUserId: string | null;
    meta?: Record<string, unknown>;
  },
  db: Db | SiteTx = platformDb(),
): Promise<CreatedInvitation> {
  const email = input.email.trim().toLowerCase();
  const link = newInviteToken();
  // A chair or co-chair starts with Get started, unless whoever invites them says otherwise.
  const meta = { ...(isChairRole(input.role) ? { [ONBOARDING_META]: true } : {}), ...(input.meta ?? {}) };

  const rows = await db
    .insert(schema.invitations)
    .values({
      siteId: input.siteId,
      email,
      name: input.name ?? null,
      role: input.role,
      clerkInvitationId: null,
      invitedByUserId: input.invitedByUserId,
      meta,
      tokenHash: link.tokenHash,
      expiresAt: link.expiresAt,
    })
    .returning({ id: schema.invitations.id });

  return { id: rows[0].id, acceptUrl: inviteLink(link.token) };
}

/**
 * A one-time sign-up ticket from Clerk for an address, and the link that
 * uses it. Without Clerk, or when Clerk will not make one (the person may
 * already have an account), the link is the sign-in page.
 */
export async function signUpTicket(
  email: string,
  signInPath = "/sign-in",
  acceptPath = "/accept-invitation",
): Promise<{ url: string; clerkInvitationId: string | null }> {
  const origin = appOrigin();
  if (env().AUTH_PROVIDER !== "clerk") return { url: `${origin}${signInPath}`, clerkInvitationId: null };
  const { clerkClient } = await import("@clerk/nextjs/server");
  try {
    const client = await clerkClient();
    const created = await client.invitations.createInvitation({
      emailAddress: email,
      redirectUrl: `${origin}${acceptPath}`,
      notify: false,
      ignoreExisting: true,
    });
    return { url: created.url || `${origin}${signInPath}`, clerkInvitationId: created.id };
  } catch (error) {
    // The person may already have an account; signing in is then enough,
    // because waiting invitations are claimed by email address.
    logWarning("Clerk did not create a sign-up ticket", error);
    return { url: `${origin}${signInPath}`, clerkInvitationId: null };
  }
}

/**
 * The link in an invitation to co-host an event. Someone who already has
 * an account signs in and finds the invitation waiting; anyone else gets
 * a sign-up ticket first. Either way they arrive at the invitation.
 */
export async function coHostInvitationLink(email: string): Promise<string> {
  const address = email.trim().toLowerCase();
  const known = await platformDb().select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, address)).limit(1);
  if (known[0]) return `${appOrigin()}/co-host`;
  if (env().AUTH_PROVIDER === "test") return `${appOrigin()}/sign-in?invited=${encodeURIComponent(address)}`;
  return (await signUpTicket(address)).url;
}

/**
 * Cancels the one-time sign-up ticket behind an invitation that has been
 * removed. Quiet on failure: without our own invitation the ticket leads
 * to an account that belongs to no site.
 */
export async function revokeSignUpTicket(clerkInvitationId: string | null): Promise<void> {
  if (!clerkInvitationId || env().AUTH_PROVIDER !== "clerk") return;
  try {
    const { clerkClient } = await import("@clerk/nextjs/server");
    const client = await clerkClient();
    await client.invitations.revokeInvitation(clerkInvitationId);
  } catch (error) {
    logWarning("Clerk did not revoke a sign-up ticket", error);
  }
}
