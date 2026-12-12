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
