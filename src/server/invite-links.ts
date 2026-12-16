import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { platformDb, schema, type Db, type SiteTx } from "@/server/db/client";
import type { SiteRole } from "@/server/db/schema";
import { appHosts, env } from "@/server/env";
import { logInfo, logWarning } from "@/server/log";

/**
 * The link in every team and Trusted Advisor invitation:
 * `<app host>/invite/<token>`.
 *
 * Mail filters such as Mimecast open every link in a message before the
 * person does. So opening this link changes nothing: it only shows the
 * page. The one-time sign-up ticket from Clerk is made when the person
 * sends the "Set your password" form, and the invitation is used when
 * their account is made (`claimWaitingInvitations` in viewer.ts).
 *
 * The token is kept only as a hash. The link works for INVITE_DAYS; after
 * that the page offers to email a new one to the address it was sent to.
 */

export const INVITE_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{20,100}$/;

/** The address sign-in and the dashboards live at, with its scheme. */
export function appOrigin(): string {
  const host = appHosts()[0];
  const local = host.startsWith("localhost") || host.includes(".localhost") || host.startsWith("127.");
  return `${local ? "http" : "https"}://${host}`;
}

export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** A new token, its hash and when it stops working. Only the hash is stored. */
export function newInviteToken(now: Date = new Date()): { token: string; tokenHash: string; expiresAt: Date } {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashInviteToken(token), expiresAt: new Date(now.getTime() + INVITE_DAYS * DAY) };
}

export function inviteLink(token: string): string {
  return `${appOrigin()}/invite/${token}`;
}

export type InviteEvent = "sent" | "link opened" | "token checked" | "ticket issued" | "accepted" | "resent" | "failed";

/**
 * One line in the server log for each step of an invitation, so a link
 * that does not work can be followed. Never the token or the address: a
 * short reference to the invitation is enough to find it.
 */
export function logInvite(event: InviteEvent, invitationId: string | null, detail?: string): void {
  const ref = invitationId ? invitationId.replace(/-/g, "").slice(0, 8) : "none";
  const line = `invite ${event} ref ${ref}${detail ? ` (${detail})` : ""}`;
  if (event === "failed") logWarning(line);
  else logInfo(line);
}

type Closed<S extends string> = { state: S; id: string; signInPath: string; siteName: string };

export type InviteState =
  | { state: "gone" }
  | Closed<"revoked">
  | Closed<"accepted">
  | Closed<"expired">
  | {
      state: "open";
      id: string;
      email: string;
      role: SiteRole;
      siteName: string;
      siteSlug: string;
      signInPath: string;
      destination: "/dashboard" | "/advisor";
      /** The person has signed in to the platform before. */
      hasAccount: boolean;
    };

function pathsFor(role: SiteRole, siteSlug: string) {
  return role === "advisor"
    ? { signInPath: `/advisor/sign-in?site=${encodeURIComponent(siteSlug)}`, destination: "/advisor" as const }
    : { signInPath: "/sign-in", destination: "/dashboard" as const };
}

async function findByToken(token: string) {
  if (!TOKEN_SHAPE.test(token)) return null;
  const rows = await platformDb()
    .select({ invitation: schema.invitations, siteName: schema.sites.name, siteSlug: schema.sites.slug })
    .from(schema.invitations)
    .innerJoin(schema.sites, eq(schema.sites.id, schema.invitations.siteId))
    .where(eq(schema.invitations.tokenHash, hashInviteToken(token)))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * What an invitation link stands for right now. Reads only: a mail
 * filter may open the link any number of times and it keeps working.
 */
export async function readInvite(token: string, now: Date = new Date()): Promise<InviteState> {
  const found = await findByToken(token);
  if (!found) {
    logInvite("token checked", null, "no such link");
    return { state: "gone" };
  }
  const { invitation, siteName, siteSlug } = found;
  const { signInPath, destination } = pathsFor(invitation.role, siteSlug);
  const base = { id: invitation.id, signInPath, siteName };
  let state: InviteState;
  if (invitation.status === "accepted") state = { state: "accepted", ...base };
  else if (invitation.status === "revoked") state = { state: "revoked", ...base };
  else if (invitation.status === "expired" || (invitation.expiresAt && invitation.expiresAt <= now)) state = { state: "expired", ...base };
  else {
    const known = await platformDb().select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, invitation.email)).limit(1);
    state = { state: "open", ...base, email: invitation.email, role: invitation.role, siteSlug, destination, hasAccount: Boolean(known[0]) };
  }
  logInvite("token checked", invitation.id, state.state);
  return state;
}

export type TicketResult =
  | { ok: true; ticket: string; destination: "/dashboard" | "/advisor" }
  | { ok: false; message: string; signInPath?: string };

export const LINK_NOT_OPEN = "This invitation link no longer works. Open it again from your email to see why.";
export const HAS_ACCOUNT = "You already have an account with this email. Sign in, and your invitation will be waiting.";
const TICKET_FAILED = "We could not finish setting up your sign-in. Please try again in a moment.";

/**
 * The "Set your password" form was sent: makes the one-time sign-up
 * ticket in Clerk now, never before. Any earlier ticket for this
 * invitation is cancelled first. The invitation stays waiting until the
 * account exists.
 */
export async function issueSignUpTicket(token: string, now: Date = new Date()): Promise<TicketResult> {
  const invite = await readInvite(token, now);
  if (invite.state !== "open") {
    logInvite("failed", invite.state === "gone" ? null : invite.id, `form sent on a ${invite.state} link`);
    return { ok: false, message: LINK_NOT_OPEN };
  }
  if (invite.hasAccount) return { ok: false, message: HAS_ACCOUNT, signInPath: invite.signInPath };
  if (env().AUTH_PROVIDER !== "clerk") return { ok: false, message: TICKET_FAILED };

  const { clerkClient } = await import("@clerk/nextjs/server");
  const client = await clerkClient();
  const [row] = await platformDb()
    .select({ clerkInvitationId: schema.invitations.clerkInvitationId })
    .from(schema.invitations)
    .where(eq(schema.invitations.id, invite.id));
  if (row?.clerkInvitationId) {
    await client.invitations.revokeInvitation(row.clerkInvitationId).catch(() => undefined);
  }
  try {
    const created = await client.invitations.createInvitation({
      emailAddress: invite.email,
      redirectUrl: `${appOrigin()}${invite.destination}`,
      notify: false,
      ignoreExisting: true,
    });
    if (!created.url) throw new Error("Clerk's invitation had no link");
    const url = new URL(created.url);
    const ticket = url.searchParams.get("__clerk_ticket") ?? url.searchParams.get("ticket");
    if (!ticket) throw new Error("Clerk's invitation had no ticket");
    await platformDb().update(schema.invitations).set({ clerkInvitationId: created.id }).where(eq(schema.invitations.id, invite.id));
    logInvite("ticket issued", invite.id);
    return { ok: true, ticket, destination: invite.destination };
  } catch (error) {
    const code = (error as { errors?: { code?: string }[] } | null)?.errors?.[0]?.code ?? "";
    logInvite("failed", invite.id, `Clerk refused the ticket${code ? `, ${code}` : ""}`);
    // Clerk will not invite an address that already has an account.
    if (/exists|duplicate|taken/i.test(code)) return { ok: false, message: HAS_ACCOUNT, signInPath: invite.signInPath };
    return { ok: false, message: TICKET_FAILED };
  }
}

/**
 * A new token for an invitation, working for another INVITE_DAYS. The
 * old link stops working. Returns the new link.
 */
export async function renewInviteToken(invitationId: string, now: Date = new Date(), db: Db | SiteTx = platformDb()): Promise<string> {
  const fresh = newInviteToken(now);
  await db
    .update(schema.invitations)
    .set({ tokenHash: fresh.tokenHash, expiresAt: fresh.expiresAt, status: "pending" })
    .where(eq(schema.invitations.id, invitationId));
  return inviteLink(fresh.token);
}

/** The invitation behind a link, for sending a new one. Only an expired one is renewed. */
export async function inviteForRenewal(token: string, now: Date = new Date()) {
  const found = await findByToken(token);
  if (!found) return "gone" as const;
  const { invitation } = found;
  const expired = invitation.status === "expired" || (invitation.status === "pending" && invitation.expiresAt !== null && invitation.expiresAt <= now);
  if (!expired) return "not_expired" as const;
  return { id: invitation.id, siteId: invitation.siteId, email: invitation.email, role: invitation.role, siteName: found.siteName };
}
