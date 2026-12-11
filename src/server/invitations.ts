import "server-only";
import { platformDb, schema, type Db, type SiteTx } from "@/server/db/client";
import type { SiteRole } from "@/server/db/schema";
import { appHosts, env } from "@/server/env";

const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;

/** The address sign-in and the dashboards live at, with its scheme. */
export function appOrigin(): string {
  const host = appHosts()[0];
  const local = host.startsWith("localhost") || host.includes(".localhost") || host.startsWith("127.");
  return `${local ? "http" : "https"}://${host}`;
}

export type CreatedInvitation = {
  id: string;
  /** The link to put in the invitation email. */
  acceptUrl: string;
};

/**
 * Records an invitation and returns the link the person uses to accept it.
 *
 * Sign-up is by invitation only, so the link carries a one-time ticket
 * from Clerk. We ask Clerk not to email it: every invitation goes out from
 * the platform's own address through SendGrid, worded by us.
 */
export async function createInvitation(
  input: {
    siteId: string;
    email: string;
    name?: string | null;
    role: SiteRole;
    invitedByUserId: string;
    meta?: Record<string, unknown>;
  },
  db: Db | SiteTx = platformDb(),
): Promise<CreatedInvitation> {
  const email = input.email.trim().toLowerCase();
  const origin = appOrigin();
  let acceptUrl = `${origin}/sign-in`;
  let clerkInvitationId: string | null = null;

  if (env().AUTH_PROVIDER === "clerk") {
    const { clerkClient } = await import("@clerk/nextjs/server");
    try {
      const client = await clerkClient();
      const created = await client.invitations.createInvitation({
        emailAddress: email,
        redirectUrl: `${origin}/accept-invitation`,
        notify: false,
        ignoreExisting: true,
      });
      clerkInvitationId = created.id;
      if (created.url) acceptUrl = created.url;
    } catch (error) {
      // The person may already have an account; signing in is then enough,
      // because waiting invitations are claimed by email address.
      console.warn("Clerk did not create a sign-up ticket:", error instanceof Error ? error.message : error);
    }
  }

  const rows = await db
    .insert(schema.invitations)
    .values({
      siteId: input.siteId,
      email,
      name: input.name ?? null,
      role: input.role,
      clerkInvitationId,
      invitedByUserId: input.invitedByUserId,
      meta: input.meta ?? {},
      expiresAt: new Date(Date.now() + THIRTY_DAYS),
    })
    .returning({ id: schema.invitations.id });

  if (env().AUTH_PROVIDER === "test") {
    acceptUrl = `${origin}/sign-in?invited=${encodeURIComponent(email)}`;
  }
  return { id: rows[0].id, acceptUrl };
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
    console.warn("Clerk did not revoke a sign-up ticket:", error instanceof Error ? error.message : error);
  }
}
