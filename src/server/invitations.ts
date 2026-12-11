import "server-only";
import { eq } from "drizzle-orm";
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
    invitedByUserId: string | null;
    meta?: Record<string, unknown>;
    /** Where someone who needs no new account signs in. A Trusted Advisor has their own sign-in. */
    signInPath?: string;
    /** Where the sign-up ticket leads. A Trusted Advisor has their own page for it. */
    acceptPath?: string;
  },
  db: Db | SiteTx = platformDb(),
): Promise<CreatedInvitation> {
  const email = input.email.trim().toLowerCase();
  const signInPath = input.signInPath ?? "/sign-in";
  const ticket = await signUpTicket(email, signInPath, input.acceptPath);
  let acceptUrl = ticket.url;
  const clerkInvitationId = ticket.clerkInvitationId;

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
    const url = new URL(signInPath, appOrigin());
    url.searchParams.set("invited", email);
    acceptUrl = url.toString();
  }
  return { id: rows[0].id, acceptUrl };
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
    console.warn("Clerk did not create a sign-up ticket:", error instanceof Error ? error.message : error);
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
    console.warn("Clerk did not revoke a sign-up ticket:", error instanceof Error ? error.message : error);
  }
}
