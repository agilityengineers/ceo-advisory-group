import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * "View as": the super admin using the platform as another person.
 *
 * These run the real sign-in layer against a pretend browser: a cookie
 * jar, and the test sign-in. Nothing here is told who is signed in; it is
 * worked out from the cookies each time, as on a real request.
 */
const browser = vi.hoisted(() => {
  const cookies = new Map<string, string>();
  class Redirected extends Error {
    constructor(readonly to: string) {
      super(`redirect to ${to}`);
    }
  }
  return {
    cookies,
    Redirected,
    jar: {
      get: (name: string) => (cookies.has(name) ? { name, value: cookies.get(name)! } : undefined),
      has: (name: string) => cookies.has(name),
      set: (name: string, value: string) => void cookies.set(name, value),
      delete: (name: string) => void cookies.delete(name),
    },
  };
});
vi.mock("next/headers", () => ({ cookies: async () => browser.jar, headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new browser.Redirected(to);
  },
  notFound: () => {
    throw new Error("not found");
  },
}));

const { viewAsAction, stopViewingAsAction } = await import("@/features/admin/people/actions");
const { loadPeople, startViewingAs, stopViewingAs } = await import("@/features/admin/people/store");
const { acceptCoHostAction } = await import("@/features/events/actions");
const { recordAudit } = await import("@/server/audit");
const { assertSignedIn, assertSiteAccess, assertSuperAdmin, assertSuperAdminSelf } = await import("@/server/auth/guards");
const { signTestSession, TEST_SESSION_COOKIE } = await import("@/server/auth/identity");
const { IMPERSONATION_COOKIE, IMPERSONATION_MINUTES, resolveImpersonation } = await import("@/server/auth/impersonation");
const { claimInvitations, getSignedInViewer, getViewer } = await import("@/server/auth/viewer");
const { ensureReferenceData } = await import("@/server/bootstrap");
const { sha256 } = await import("@/server/crypto");
const { platformDb, schema } = await import("@/server/db/client");
const { forgetSiteCache } = await import("@/server/tenancy/sites");
const { makeMember, makeSite, makeUser, resetDatabase } = await import("./helpers");

const OWNER = "owner@platform.test";
const REFUSED = "You do not have access to do that.";

/** Signs the pretend browser in as one person, keeping whatever other cookies it holds. */
function signIn(email: string) {
  browser.cookies.set(TEST_SESSION_COOKIE, signTestSession(email, "auth-secret-for-tests"));
}

/** Presses "View as" for one person, as the People screen sends it. Returns where it went, or what it said. */
async function viewAs(userId: string): Promise<string> {
  const form = new FormData();
  form.set("userId", userId);
  try {
    const answer = await viewAsAction({ ok: true }, form);
    return answer.message ?? "";
  } catch (error) {
    if (error instanceof browser.Redirected) return error.to;
    throw error;
  }
}

const stop = () => stopViewingAsAction();

const rows = () => platformDb().select().from(schema.impersonations).orderBy(schema.impersonations.startedAt);
const record = (action: string) => platformDb().select().from(schema.auditLog).where(eq(schema.auditLog.action, action));

beforeEach(async () => {
  await resetDatabase();
  await ensureReferenceData();
  forgetSiteCache();
  browser.cookies.clear();
});

describe("View as", () => {
  it("gives the super admin one person's access, and no more than that person has", async () => {
    const alpha = await makeSite("alpha");
    await makeSite("bravo");
    const amy = await makeMember(alpha.id, "assistant", "amy@alpha.test");
    signIn(OWNER);
    const owner = (await getViewer())!;
    expect(owner).toMatchObject({ email: OWNER, isSuperAdmin: true });
    // Before: the super admin acts as a chair on every site.
    expect((await assertSiteAccess("bravo", "site.settings")).role).toBe("chair");

    expect(await viewAs(amy.user.id)).toBe("/dashboard");

    const viewer = (await getViewer())!;
    expect(viewer).toMatchObject({
      userId: amy.user.id,
      email: "amy@alpha.test",
      isSuperAdmin: false,
      impersonatedBy: { userId: owner.userId, email: OWNER },
    });
    expect(viewer.memberships.map((membership) => [membership.siteSlug, membership.role])).toEqual([["alpha", "assistant"]]);

    // The assistant's two screens open; nothing else of her site does, no other site, and no super admin action.
    const context = await assertSiteAccess("alpha", "meetings.edit");
    expect(context).toMatchObject({ role: "assistant", isChair: false, actingAsSuperAdmin: false, memberId: amy.member.id });
    await expect(assertSiteAccess("alpha", "site.settings")).rejects.toThrow(REFUSED);
    await expect(assertSiteAccess("alpha", "site.team")).rejects.toThrow(REFUSED);
    await expect(assertSiteAccess("bravo", "meetings.edit")).rejects.toThrow(REFUSED);
    await expect(assertSuperAdmin()).rejects.toThrow(REFUSED);

    // The person really signed in has not changed.
    expect(await getSignedInViewer()).toMatchObject({ userId: owner.userId, isSuperAdmin: true });
    expect((await assertSuperAdminSelf()).userId).toBe(owner.userId);
  });

  it("ends when the super admin stops, and the record says who they viewed as", async () => {
    const alpha = await makeSite("alpha");
    const alice = await makeMember(alpha.id, "chair", "alice@alpha.test");
    signIn(OWNER);
    const owner = (await getViewer())!;
    await viewAs(alice.user.id);
    expect((await getViewer())!.userId).toBe(alice.user.id);

    await stop();
    expect(browser.cookies.has(IMPERSONATION_COOKIE)).toBe(false);
    expect(await getViewer()).toMatchObject({ userId: owner.userId, isSuperAdmin: true });
    expect((await getViewer())!.impersonatedBy).toBeUndefined();
    expect((await rows()).map((row) => row.endedAt !== null)).toEqual([true]);

    // Both lines are in the super admin's own name, about the person.
    for (const action of ["view_as.started", "view_as.stopped"]) {
      expect(await record(action)).toMatchObject([{ actorUserId: owner.userId, impersonatorUserId: null, targetType: "user", targetId: alice.user.id }]);
    }
    // Stopping again is harmless, and so is stopping when nobody is signed in: the cookie still goes.
    await stop();
    expect(await record("view_as.stopped")).toHaveLength(1);
    browser.cookies.clear();
    browser.cookies.set(IMPERSONATION_COOKIE, "left-over");
    await stop();
    expect(browser.cookies.has(IMPERSONATION_COOKIE)).toBe(false);
  });

  it("is refused to everyone but the super admin, and changes nothing", async () => {
    const alpha = await makeSite("alpha");
    const alice = await makeMember(alpha.id, "chair", "alice@alpha.test");
    const amy = await makeMember(alpha.id, "assistant", "amy@alpha.test");

    // Signed out, then a chair.
    expect(await viewAs(amy.user.id)).toBe(REFUSED);
    signIn("alice@alpha.test");
    expect(await viewAs(amy.user.id)).toBe(REFUSED);
    expect(browser.cookies.has(IMPERSONATION_COOKIE)).toBe(false);
    expect(await rows()).toEqual([]);

    // The store checks for itself, whatever called it.
    const chair = (await getViewer())!;
    await expect(startViewingAs(chair, { userId: amy.user.id, sessionId: null })).rejects.toThrow(REFUSED);
    await expect(loadPeople(chair)).rejects.toThrow(REFUSED);
    await expect(stopViewingAs(chair)).rejects.toThrow(REFUSED);
    expect(chair.userId).toBe(alice.user.id);
    expect(await rows()).toEqual([]);
  });

  it("must be stopped before it is started for someone else", async () => {
    const alpha = await makeSite("alpha");
    const alice = await makeMember(alpha.id, "chair", "alice@alpha.test");
    const amy = await makeMember(alpha.id, "assistant", "amy@alpha.test");
    signIn(OWNER);
    await getViewer();
    await viewAs(alice.user.id);

    // While viewing as the chair, the super admin is the chair: View as is not hers to use.
    expect(await viewAs(amy.user.id)).toBe(REFUSED);
    const asChair = (await getViewer())!;
    await expect(startViewingAs(asChair, { userId: amy.user.id, sessionId: null })).rejects.toThrow(REFUSED);
    await expect(loadPeople(asChair)).rejects.toThrow(REFUSED);
    expect((await getViewer())!.userId).toBe(alice.user.id);

    await stop();
    expect(await viewAs(amy.user.id)).toBe("/dashboard");
    expect((await getViewer())!.userId).toBe(amy.user.id);
    // One open at a time.
    expect((await rows()).filter((row) => row.endedAt === null)).toHaveLength(1);
  });

  it("never views as a super admin, as yourself, or as nobody", async () => {
    const other = await makeUser("second-owner@platform.test", { superAdmin: true });
    signIn(OWNER);
    const owner = (await getViewer())!;
    expect(await viewAs(other.id)).toBe("You cannot view as another super admin.");
    expect(await viewAs(owner.userId)).toBe("That is your own account.");
    expect(await viewAs("00000000-0000-4000-8000-000000000009")).toBe("That person is no longer here. Refresh the page and try again.");
    expect(await viewAs("not-an-id")).toBe("Choose a person first.");
    expect(await rows()).toEqual([]);
    expect(browser.cookies.has(IMPERSONATION_COOKIE)).toBe(false);
  });

  it("stops at once if the person being viewed as becomes a super admin", async () => {
    const alpha = await makeSite("alpha");
    const alice = await makeMember(alpha.id, "chair", "alice@alpha.test");
    signIn(OWNER);
    const owner = (await getViewer())!;
    await viewAs(alice.user.id);
    await platformDb().update(schema.users).set({ isSuperAdmin: true }).where(eq(schema.users.id, alice.user.id));
    expect((await getViewer())!.userId).toBe(owner.userId);
  });

  it("is worth nothing in anyone else's hands", async () => {
    const alpha = await makeSite("alpha");
    const alice = await makeMember(alpha.id, "chair", "alice@alpha.test");
    const amy = await makeMember(alpha.id, "assistant", "amy@alpha.test");
    await makeUser("second-owner@platform.test", { superAdmin: true });
    signIn(OWNER);
    await getViewer();
    await viewAs(alice.user.id);
    const token = browser.cookies.get(IMPERSONATION_COOKIE)!;

    // The same cookie in the assistant's browser: she is still herself.
    signIn("amy@alpha.test");
    expect(await getViewer()).toMatchObject({ userId: amy.user.id });
    expect((await getViewer())!.impersonatedBy).toBeUndefined();

    // And in another super admin's: it was not theirs to begin with.
    signIn("second-owner@platform.test");
    expect(await getViewer()).toMatchObject({ email: "second-owner@platform.test", isSuperAdmin: true });

    // A made-up token, and a token of the wrong shape, mean nothing.
    signIn(OWNER);
    const owner = { externalId: `test:${OWNER}`, sessionId: null };
    expect(await resolveImpersonation(token, owner)).toMatchObject({ targetUserId: alice.user.id });
    expect(await resolveImpersonation(`${token.slice(0, -1)}${token.endsWith("A") ? "B" : "A"}`, owner)).toBeNull();
    expect(await resolveImpersonation("' or 1=1 --", owner)).toBeNull();
    expect(await resolveImpersonation(undefined, owner)).toBeNull();

    // Once the super admin is no longer one, it is over.
    await platformDb().update(schema.users).set({ isSuperAdmin: false }).where(eq(schema.users.email, OWNER));
    expect(await resolveImpersonation(token, owner)).toBeNull();
    expect((await getViewer())!.email).toBe(OWNER);
  });

  it("belongs to the sign-in it was started in: signing out ends it", async () => {
    const alpha = await makeSite("alpha");
    const alice = await makeMember(alpha.id, "chair", "alice@alpha.test");
    signIn(OWNER);
    const owner = (await getViewer())!;
    const started = await startViewingAs(owner, { userId: alice.user.id, sessionId: "sess_first" });
    const who = { externalId: `test:${OWNER}` };

    expect(await resolveImpersonation(started.token, { ...who, sessionId: "sess_first" })).toMatchObject({ targetUserId: alice.user.id });
    // The same person, signed in afresh, or with no session at all.
    expect(await resolveImpersonation(started.token, { ...who, sessionId: "sess_second" })).toBeNull();
    expect(await resolveImpersonation(started.token, { ...who, sessionId: null })).toBeNull();
    // The session's id is kept only as a hash.
    expect((await rows())[0].sessionHash).toBe(sha256("sess_first"));
  });

  it("runs out on its own after an hour", async () => {
    const alpha = await makeSite("alpha");
    const alice = await makeMember(alpha.id, "chair", "alice@alpha.test");
    signIn(OWNER);
    const owner = (await getViewer())!;
    const began = new Date("2026-03-02T15:00:00Z");
    const started = await startViewingAs(owner, { userId: alice.user.id, sessionId: null }, began);
    expect(IMPERSONATION_MINUTES).toBe(60);
    expect(started.expiresAt.toISOString()).toBe("2026-03-02T16:00:00.000Z");

    const who = { externalId: `test:${OWNER}`, sessionId: null };
    expect(await resolveImpersonation(started.token, who, new Date("2026-03-02T15:59:59Z"))).not.toBeNull();
    expect(await resolveImpersonation(started.token, who, new Date("2026-03-02T16:00:00Z"))).toBeNull();

    // Read on a real request, long after: the super admin is simply themselves again.
    browser.cookies.set(IMPERSONATION_COOKIE, started.token);
    expect((await getViewer())!.userId).toBe(owner.userId);
    // It ran out; nobody stopped it, so the row is left as it ended.
    expect(await stopViewingAs(owner)).toBe(0);
    expect((await rows())[0].endedAt).toBeNull();
  });

  it("keeps only a hash of the token, and puts the token where scripts cannot read it", async () => {
    const alpha = await makeSite("alpha");
    const alice = await makeMember(alpha.id, "chair", "alice@alpha.test");
    signIn(OWNER);
    await getViewer();
    await viewAs(alice.user.id);
    const token = browser.cookies.get(IMPERSONATION_COOKIE)!;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const [row] = await rows();
    expect(row.tokenHash).toBe(sha256(token));
    expect(JSON.stringify(row)).not.toContain(token);
    expect(JSON.stringify(await platformDb().select().from(schema.auditLog))).not.toContain(token);

    const { impersonationCookieOptions } = await import("@/server/auth/impersonation");
    expect(impersonationCookieOptions(true)).toEqual({ httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 3600 });
    expect(impersonationCookieOptions(false).secure).toBe(false);
  });

  it("records what the super admin does as someone under both names", async () => {
    const alpha = await makeSite("alpha");
    const alice = await makeMember(alpha.id, "chair", "alice@alpha.test");
    signIn(OWNER);
    const owner = (await getViewer())!;

    // The super admin's own work carries one name.
    await recordAudit({ siteId: alpha.id, actorUserId: owner.userId, action: "test.own" });
    await viewAs(alice.user.id);
    // Work done as the chair names the chair, and the super admin behind it.
    const context = await assertSiteAccess("alpha", "site.settings");
    await recordAudit({ siteId: alpha.id, actorUserId: context.viewer.userId, action: "test.as_chair" });
    await stop();
    await recordAudit({ siteId: alpha.id, actorUserId: owner.userId, action: "test.after" });

    expect(await record("test.own")).toMatchObject([{ actorUserId: owner.userId, impersonatorUserId: null }]);
    expect(await record("test.as_chair")).toMatchObject([{ actorUserId: alice.user.id, impersonatorUserId: owner.userId }]);
    expect(await record("test.after")).toMatchObject([{ actorUserId: owner.userId, impersonatorUserId: null }]);
  });

  it("leaves a person's own answers to them", async () => {
    const alpha = await makeSite("alpha");
    const bravo = await makeSite("bravo");
    const alice = await makeMember(alpha.id, "chair", "alice@alpha.test");
    // Alice has been invited to a second site and has not opened it yet.
    await platformDb().insert(schema.invitations).values({ siteId: bravo.id, email: "alice@alpha.test", role: "co_chair" });
    signIn(OWNER);
    await getViewer();
    await viewAs(alice.user.id);

    const viewer = (await getViewer())!;
    expect(await claimInvitations(viewer)).toBe(0);
    expect(await platformDb().select({ status: schema.invitations.status }).from(schema.invitations)).toEqual([{ status: "pending" }]);
    expect(
      await platformDb()
        .select()
        .from(schema.siteMembers)
        .where(and(eq(schema.siteMembers.userId, alice.user.id), eq(schema.siteMembers.siteId, bravo.id))),
    ).toEqual([]);

    // Nor an invitation to co-host an event.
    await expect(assertSignedIn()).rejects.toThrow("Only alice@alpha.test can answer this. You are viewing as them.");
    expect(await acceptCoHostAction("00000000-0000-4000-8000-000000000001")).toMatchObject({ ok: false });

    // Signed in as herself, it is hers: her first sign-in accepts it.
    await stop();
    signIn("alice@alpha.test");
    expect((await getViewer())!.memberships.map((membership) => [membership.siteSlug, membership.role]).sort()).toEqual([
      ["alpha", "chair"],
      ["bravo", "co_chair"],
    ]);
    expect(await platformDb().select({ status: schema.invitations.status }).from(schema.invitations)).toEqual([{ status: "accepted" }]);
  });

  it("lists everyone who has signed in with what they can open, and no super admin", async () => {
    const alpha = await makeSite("alpha");
    const bravo = await makeSite("bravo");
    const alice = await makeMember(alpha.id, "chair", "alice@alpha.test");
    await platformDb().insert(schema.chairProfiles).values({ siteId: alpha.id, memberId: alice.member.id, firstName: "Alice", lastName: "Chair" });
    await platformDb().insert(schema.siteMembers).values({ siteId: bravo.id, userId: alice.user.id, role: "assistant" });
    const amy = await makeMember(alpha.id, "assistant", "amy@alpha.test");
    await platformDb().insert(schema.invitations).values({ siteId: alpha.id, email: "amy@alpha.test", role: "assistant", name: "Amy Assistant", status: "accepted", acceptedAt: new Date() });
    // Removed from her only site, and somebody still only invited.
    const gone = await makeMember(bravo.id, "assistant", "gone@bravo.test");
    await platformDb().update(schema.siteMembers).set({ status: "removed" }).where(eq(schema.siteMembers.id, gone.member.id));
    await platformDb().insert(schema.invitations).values({ siteId: bravo.id, email: "waiting@bravo.test", role: "chair", name: "Wade Waiting" });
    await makeUser("second-owner@platform.test", { superAdmin: true });
    signIn(OWNER);

    const people = await loadPeople((await getViewer())!);
    expect(people).toEqual([
      {
        userId: alice.user.id,
        name: "Alice Chair",
        email: "alice@alpha.test",
        // Site by site, in order of the sites' names.
        // A co-chair's or an assistant's row carries what the super admin can change there: the role, and Full access.
        access: [
          { role: "Chair", site: alpha.name },
          { role: "Assistant", site: bravo.name, member: { siteSlug: "bravo", memberId: expect.any(String), role: "assistant", fullAccess: false } },
        ].sort((a, b) => a.site.localeCompare(b.site)),
      },
      {
        userId: amy.user.id,
        name: "Amy Assistant",
        email: "amy@alpha.test",
        access: [{ role: "Assistant", site: alpha.name, member: { siteSlug: "alpha", memberId: amy.member.id, role: "assistant", fullAccess: false } }],
      },
      { userId: gone.user.id, name: null, email: "gone@bravo.test", access: [] },
    ]);

    // With Full access, the row says so.
    await platformDb().update(schema.siteMembers).set({ fullAccess: true }).where(eq(schema.siteMembers.id, amy.member.id));
    const amyNow = (await loadPeople((await getViewer())!)).find((person) => person.userId === amy.user.id);
    expect(amyNow?.access[0]).toMatchObject({ role: "Assistant with full access", member: { fullAccess: true } });
  });
});
