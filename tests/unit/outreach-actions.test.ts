import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Viewer } from "@/server/auth/viewer";

/**
 * The server actions behind Chair outreach and the Add-ons page, called
 * as a browser would call them: whoever is signed in is all they know.
 */
const signedIn = vi.hoisted(() => ({ viewer: null as Viewer | null }));
vi.mock("@/server/auth/viewer", () => ({ getViewer: async () => signedIn.viewer }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const outreach = await import("@/features/admin/outreach/actions");
const { askAboutAddOnAction } = await import("@/features/add-ons/actions");
const { loadAdminAddOns } = await import("@/features/admin/outreach/add-ons-admin");
const { loadOutreachChairs } = await import("@/features/admin/outreach/store");
const { startingMessage } = await import("@/features/admin/outreach/rules");
const { ensureReferenceData } = await import("@/server/bootstrap");
const { fakeWorld, resetFakeWorld } = await import("@/server/services/fake-world");
const { makeMember, makeSite, makeUser, resetDatabase } = await import("./helpers");
const { resendChairInviteAction } = await import("@/features/admin/actions");
const { createChairSite } = await import("@/server/chair-sites");
const { claimInvitations } = await vi.importActual<typeof import("@/server/auth/viewer")>("@/server/auth/viewer");
const { readInvite } = await import("@/server/invite-links");
const { loadWaitingChairs, loadAdminSites } = await import("@/features/admin/queries");
const { platformDb, schema } = await import("@/server/db/client");
const { sendOutreach } = await import("@/features/admin/outreach/store");
const { sendSchema } = await import("@/features/admin/outreach/rules");
const { eq } = await import("drizzle-orm");

function as(user: { id: string; email: string }, superAdmin: boolean, memberships: Viewer["memberships"] = []): Viewer {
  return { userId: user.id, email: user.email, name: user.email, isSuperAdmin: superAdmin, memberships };
}

beforeEach(async () => {
  await resetDatabase();
  await ensureReferenceData();
  resetFakeWorld();
  signedIn.viewer = null;
});

describe("Chair outreach actions", () => {
  it("refuse everyone but the super admin, and change nothing", async () => {
    const site = await makeSite("alpha");
    const chair = await makeMember(site.id, "chair", "chair@alpha.test");
    const [desk] = await loadAdminAddOns();
    const form = (values: Record<string, string>) => {
      const data = new FormData();
      for (const [key, value] of Object.entries(values)) data.set(key, value);
      return data;
    };
    const message = { ...startingMessage("invitation", "Someone"), kind: "invitation", invite: "victim@chairs.test" };
    const csv = new FormData();
    csv.set("file", new File(["x@chairs.test"], "list.csv", { type: "text/csv" }));
    const attempts = () => [
      outreach.addChairAction(form({ name: "X", email: "x@chairs.test" })),
      outreach.importChairsAction(csv),
      outreach.setStageAction("00000000-0000-4000-8000-000000000001", "joined"),
      outreach.unsubscribeChairAction("00000000-0000-4000-8000-000000000001"),
      outreach.removeChairAction("00000000-0000-4000-8000-000000000001"),
      outreach.saveQuestionsAction(["Hijacked?"]),
      outreach.previewSendAction(message),
      outreach.sendOutreachAction(message),
      outreach.sendTestAction(message),
      outreach.switchAddOnAction(desk.id, false),
      outreach.setAddOnAudienceAction(desk.id, "feedback"),
      outreach.saveAddOnAction(form({ id: desk.id, name: "Hijacked", description: "x", link: "https://evil.example/" })),
      outreach.saveAddOnAction(form({ name: "New", description: "x", link: "https://evil.example/" })),
    ];

    for (const who of [
      null,
      as(chair.user, false, [{ memberId: chair.member.id, siteId: site.id, siteSlug: site.slug, siteName: site.name, role: "chair", capabilities: null }]),
    ]) {
      signedIn.viewer = who;
      for (const result of await Promise.all(attempts())) expect(result).toMatchObject({ ok: false, message: "You do not have access to do that." });
    }
    expect(fakeWorld().sent).toEqual([]);
    expect(await loadOutreachChairs()).toEqual([]);
    expect((await loadAdminAddOns()).map((a) => [a.name, a.promoted, a.audience])[0]).toEqual(["The Authority Desk", true, "joined"]);
  });

  it("work for the super admin", async () => {
    signedIn.viewer = as(await makeUser("owner@platform.test", { superAdmin: true }), true);
    const data = new FormData();
    data.set("name", "Ann Able");
    data.set("email", "ann@chairs.test");
    expect(await outreach.addChairAction(data)).toEqual({ ok: true, message: "Ann Able is on your list at Invited." });
    const again = await outreach.addChairAction(data);
    expect(again).toMatchObject({ ok: false, errors: { email: "That chair is already on your list." } });
    const bad = await outreach.sendOutreachAction({ kind: "addon", subject: "S", body: "B", to: "joined" });
    expect(bad).toMatchObject({ ok: false, message: "Choose the add-on to introduce." });
  });
});

describe("Ask about this", () => {
  it("needs the Add-ons screen on that site", async () => {
    const site = await makeSite("alpha");
    const other = await makeSite("bravo");
    const chair = await makeMember(site.id, "chair", "chair@alpha.test");
    const helper = await makeMember(site.id, "assistant", "helper@alpha.test");
    const [desk] = await loadAdminAddOns();
    const membership = (member: typeof chair, role: "chair" | "assistant") => ({
      memberId: member.member.id,
      siteId: site.id,
      siteSlug: site.slug,
      siteName: site.name,
      role,
      capabilities: null,
    });

    signedIn.viewer = as(helper.user, false, [membership(helper, "assistant")]);
    expect(await askAboutAddOnAction("alpha", desk.id)).toEqual({ ok: false, message: "You do not have access to do that." });
    signedIn.viewer = as(chair.user, false, [membership(chair, "chair")]);
    expect(await askAboutAddOnAction(other.slug, desk.id)).toEqual({ ok: false, message: "You do not have access to do that." });
    expect(fakeWorld().sent).toEqual([]);
    expect(await askAboutAddOnAction("alpha", desk.id)).toMatchObject({ ok: true });
    expect(fakeWorld().sent.map((m) => m.to)).toEqual(["owner@platform.test"]);
  });
});

describe("Resend invite, on All chair sites", () => {

  const formWith = (invitationId: string) => {
    const data = new FormData();
    data.set("invitationId", invitationId);
    return data;
  };
  const linkIn = (text: string | undefined) => text?.match(/\/invite\/([A-Za-z0-9_-]{43})/)?.[1];

  async function waitingSite() {
    const made = await createChairSite({ siteName: "Alpharetta CEO Group", slug: "alpharetta", chairName: "Cal Chair", chairEmail: "cal@vistage.test", createdByUserId: null });
    return { ...made, firstToken: made.acceptUrl.split("/invite/")[1] };
  }

  it("sends a new, working link whatever the chair's stage, and the old link stops working", async () => {
    const owner = await makeUser("owner@platform.test", { superAdmin: true });
    const { invitationId, firstToken } = await waitingSite();
    // Chair outreach shows them at Joined by hand: it makes no difference.
    await platformDb().insert(schema.outreachChairs).values({ email: "cal@vistage.test", stageOverride: "joined", stageOverrideAt: new Date() });

    expect(await loadWaitingChairs(await loadAdminSites())).toMatchObject([{ invitationId, email: "cal@vistage.test", expired: false }]);

    signedIn.viewer = as({ id: owner.id, email: owner.email }, true);
    const answer = await resendChairInviteAction({ ok: true }, formWith(invitationId));
    expect(answer).toMatchObject({ ok: true });
    const mail = fakeWorld().sent.at(-1);
    expect(mail).toMatchObject({ to: "cal@vistage.test", subject: "Your chair site is ready to set up", from: "chair-invite@platform.test" });
    const fresh = linkIn(mail?.text);
    expect(fresh).toBeTruthy();
    expect((await readInvite(fresh!)).state).toBe("open");
    expect((await readInvite(firstToken)).state).toBe("gone");
  });

  it("brings an expired link back to life", async () => {
    const owner = await makeUser("owner@platform.test", { superAdmin: true });
    const { invitationId } = await waitingSite();
    await platformDb().update(schema.invitations).set({ status: "expired", expiresAt: new Date(Date.now() - 1000) });
    expect((await loadWaitingChairs(await loadAdminSites()))[0]).toMatchObject({ expired: true });
    signedIn.viewer = as({ id: owner.id, email: owner.email }, true);
    expect(await resendChairInviteAction({ ok: true }, formWith(invitationId))).toMatchObject({ ok: true });
    expect((await readInvite(linkIn(fakeWorld().sent.at(-1)?.text)!)).state).toBe("open");
  });

  it("is refused to anyone but the super admin, and for a chair who has signed in", async () => {
    const owner = await makeUser("owner@platform.test", { superAdmin: true });
    const { invitationId } = await waitingSite();
    const someone = await makeUser("someone@chairs.test");
    signedIn.viewer = as({ id: someone.id, email: someone.email }, false);
    expect(await resendChairInviteAction({ ok: true }, formWith(invitationId))).toMatchObject({ ok: false });
    expect(fakeWorld().sent).toEqual([]);

    const cal = await makeUser("cal@vistage.test");
    await claimInvitations({ userId: cal.id, email: cal.email });
    expect(await loadWaitingChairs(await loadAdminSites())).toEqual([]);
    signedIn.viewer = as({ id: owner.id, email: owner.email }, true);
    expect(await resendChairInviteAction({ ok: true }, formWith(invitationId))).toMatchObject({ ok: false, message: expect.stringContaining("has been used") });
  });

  it("says why, in SendGrid's words, when the email does not go", async () => {
    const owner = await makeUser("owner@platform.test", { superAdmin: true });
    const { invitationId } = await waitingSite();
    fakeWorld().refuseMail["cal@vistage.test"] = "The from address does not match a verified Sender Identity";
    signedIn.viewer = as({ id: owner.id, email: owner.email }, true);
    const answer = await resendChairInviteAction({ ok: true }, formWith(invitationId));
    expect(answer).toMatchObject({ ok: false, emailFailed: true });
    expect(answer.message).toContain("SendGrid answered 403: The from address does not match a verified Sender Identity");

    // And a reminder from Chair outreach reports the same reason.
    const report = await sendOutreach(
      as({ id: owner.id, email: owner.email }, true),
      sendSchema.parse({ ...startingMessage("invitation", "Owner"), kind: "invitation", invite: "cal@vistage.test" }),
    );
    expect(report).toMatchObject({ sent: 0, failed: 1 });
    expect(report.problems[0]).toContain("does not match a verified Sender Identity");
    const [logged] = await platformDb().select().from(schema.emailLog).where(eq(schema.emailLog.kind, "chair_invitation_resent"));
    expect(logged).toMatchObject({ status: "failed" });
    expect(logged.error).toContain("verified Sender Identity");
  });
});
